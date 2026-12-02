// The List-Writer's Scriptorium's boss fight times on a cap 50 copy of the content (cap 50 stage 4, lane s4dun,
// 2026-12-01): the party bot (a party of four at the cap, seeds 1 to 3, and a lone Warden) and the dungeon bot (every
// class alone), the same runs qa/world/scriptorium.test.mjs gates. A report, not a test: prints one line per run and
// SCRIPTORIUM_TIMES: ok=<bool> (party: every boss inside BOSS_SEC, 60 to 300 s, at most 2 deaths and no wipe; solo:
// every class clears with at most 2 deaths, each boss 20 to 300 s: a time tax, not a wall).
//
//   node qa/sim/scriptorium_times.mjs [--seeds 1,2,3] [--solo warden,mender,...] [--level 50] [--solo-level 49] [--trace]
import { content50 } from '../world/_cap50.mjs';
import { clearRun } from './dungeon_bot.mjs';
import { partyRun, partyOk, PARTY4, BOSS_SEC } from './party_bot.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const seeds = arg('--seeds', '1,2,3').split(',').filter(Boolean).map(Number);
const solo = arg('--solo', 'warden,mender,scribe,wayfinder,inkblade').split(',').filter(Boolean);
const level = Number(arg('--level', '50')), soloLevel = Number(arg('--solo-level', '49'));
const trace = process.argv.includes('--trace');
const C = { ...content50(), spawns: [], nightSpawns: [] };
let ok = true;
for (const seed of seeds) {
  const t0 = Date.now();
  const r = partyRun('scriptorium', { party: PARTY4, level, seed, withContent: C, trace });
  const good = partyOk(r);
  ok = ok && good;
  console.log(`party4 at ${level} seed ${seed}: cleared=${r.cleared} deaths=${r.deaths} wipes=${r.wipes} minutes=${r.minutes} bosses=${JSON.stringify(r.bosses)} ${good ? 'ok' : 'FAIL'} (${Date.now() - t0} ms)`);
}
if (!process.argv.includes('--no-lone')) {
  const s = partyRun('scriptorium', { party: ['warden'], level: soloLevel, seed: 1, withContent: C });
  const good = s.cleared && s.deaths <= 2;
  ok = ok && good;
  console.log(`party bot, lone warden at ${soloLevel}: cleared=${s.cleared} deaths=${s.deaths} minutes=${s.minutes} bosses=${JSON.stringify(s.bosses)} ${good ? 'ok' : 'FAIL'}`);
}
for (const cls of solo) {
  const t0 = Date.now();
  const r = clearRun('scriptorium', cls, soloLevel, { seed: 1, withContent: C, trace });
  const good = r.cleared && r.deaths <= 2 && Object.values(r.bosses).every((s) => s >= 20 && s <= 300);
  ok = ok && good;
  console.log(`solo ${cls} at ${soloLevel}: cleared=${r.cleared} deaths=${r.deaths} minutes=${r.minutes} bosses=${JSON.stringify(r.bosses)} ${good ? 'ok' : 'FAIL'} (${Date.now() - t0} ms)`);
}
console.log(`party band ${BOSS_SEC.join(' to ')} s`);
console.log(`SCRIPTORIUM_TIMES: ok=${ok}`);
