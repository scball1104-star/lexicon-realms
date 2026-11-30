// The Lampblack Mine's boss fight times on a cap 45 copy of the content (cap 45 stage 3, 2026-11-29): the party bot (a
// party of four at the cap, seeds 1 to 3, and a lone Warden) and the dungeon bot (every class alone), the same runs
// qa/world/lampblack_mine.test.mjs gates. A report, not a test: prints one line per run and LAMPBLACK_TIMES: ok=<bool>
// (party: the Wick-Eater inside BOSS_SEC, 60 to 300 s, 0 deaths; solo: every class clears with at most 2 deaths, the boss
// 20 to 240 s: a time tax, not a wall).
//
//   node qa/sim/lampblack_times.mjs [--seeds 1,2,3] [--solo warden,mender,...] [--level 45] [--solo-level 44]
import { content45 } from '../world/_cap45.mjs';
import { clearRun } from './dungeon_bot.mjs';
import { partyRun, partyOk, PARTY4, BOSS_SEC } from './party_bot.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const seeds = arg('--seeds', '1,2,3').split(',').map(Number);
const solo = arg('--solo', 'warden,mender,scribe,wayfinder,inkblade').split(',').filter(Boolean);
const level = Number(arg('--level', '45')), soloLevel = Number(arg('--solo-level', '44'));
const C = { ...content45(), spawns: [], nightSpawns: [] };
let ok = true;
for (const seed of seeds) {
  const t0 = Date.now();
  const r = partyRun('lampblack_mine', { party: PARTY4, level, seed, withContent: C });
  const good = partyOk(r) && r.deaths === 0;
  ok = ok && good;
  console.log(`party4 at ${level} seed ${seed}: cleared=${r.cleared} deaths=${r.deaths} wipes=${r.wipes} bosses=${JSON.stringify(r.bosses)} ${good ? 'ok' : 'FAIL'} (${Date.now() - t0} ms)`);
}
{
  const s = partyRun('lampblack_mine', { party: ['warden'], level: soloLevel, seed: 1, withContent: C });
  const good = s.cleared && s.deaths <= 2;
  ok = ok && good;
  console.log(`party bot, lone warden at ${soloLevel}: cleared=${s.cleared} deaths=${s.deaths} bosses=${JSON.stringify(s.bosses)} ${good ? 'ok' : 'FAIL'}`);
}
for (const cls of solo) {
  const t0 = Date.now();
  const r = clearRun('lampblack_mine', cls, soloLevel, { seed: 1, withContent: C });
  const good = r.cleared && r.deaths <= 2 && Object.values(r.bosses).every((s) => s >= 20 && s <= 240);
  ok = ok && good;
  console.log(`solo ${cls} at ${soloLevel}: cleared=${r.cleared} deaths=${r.deaths} minutes=${r.minutes} bosses=${JSON.stringify(r.bosses)} ${good ? 'ok' : 'FAIL'} (${Date.now() - t0} ms)`);
}
console.log(`party band ${BOSS_SEC.join(' to ')} s`);
console.log(`LAMPBLACK_TIMES: ok=${ok}`);
