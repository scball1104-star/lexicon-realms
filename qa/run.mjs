// Test runner. No dependencies. Runs every qa/tests/*.test.mjs (or the files named on the command line).
//
//   node qa/run.mjs                 all tests
//   node qa/run.mjs determinism     only files whose name contains "determinism"
//   node qa/run.mjs --smoke         the fast gate (every merge, about 1 minute): every test except those listed slow in
//                                   qa/smoke_times.json (over SMOKE_CAP_MS in the last recorded full run). A test that is
//                                   not listed (a new one) runs. The full suite (no flag) is the gate before every push.
//   node qa/run.mjs --record-times  a full run that, when every test passes, rewrites qa/smoke_times.json from this run's
//                                   timings (commit it; re-record when the smoke gate drifts over 2 minutes)
//
// A test file exports `tests`: [{ name, fn }] (fn may be async and throws on failure). Each test has a time ceiling
// (TEST_MS); the whole run exits 1 on any failure and prints REALMS_QA: pass=<n> fail=<n> last (machine-read sentinel).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const TEST_MS = 20000;
const here = path.dirname(fileURLToPath(import.meta.url));
// qa/tests (foundation, ui, audio), qa/sim (combat, progression), qa/world (zones, quests, loot, vendors), qa/render (renderer)
const DIRS = ['tests', 'sim', 'world', 'render'].map((d) => path.join(here, d)).filter((d) => fs.existsSync(d));
const SMOKE_CAP_MS = 1000;
const argv = process.argv.slice(2);
const SMOKE = argv.includes('--smoke'), RECORD = argv.includes('--record-times');
const filters = argv.filter((a) => !a.startsWith('--'));
const TIMES_FILE = path.join(here, 'smoke_times.json');
let slowSet = new Set();
if (SMOKE) {
  try { slowSet = new Set(Object.keys(JSON.parse(fs.readFileSync(TIMES_FILE, 'utf8')).slow || {})); } catch (e) { console.log(`  smoke: no usable ${TIMES_FILE} (${e.message}); running every test`); }
}
const timings = {};
let skipped = 0;
const files = DIRS.flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs') && (!filters.length || filters.some((x) => f.includes(x)))).sort().map((f) => path.join(dir, f)));

let pass = 0, fail = 0;
const t0 = Date.now();
// on GitHub Actions, a crash outside a test (a file that will not load, a stray rejection) is an annotation too
const ghNote = (title, e) => { if (process.env.GITHUB_ACTIONS) console.log(`::error title=${title}::${String(e && e.stack || e).split('\n').slice(0, 4).join(' | ').replace(/[\r\n%]/g, ' ')}`); };
let current = 'run.mjs';
process.on('uncaughtException', (e) => { ghNote(`uncaught in ${current}`, e); console.log(`  CRASH ${current}: ${e && e.stack || e}`); process.exit(1); });
process.on('unhandledRejection', (e) => { ghNote(`unhandled rejection in ${current}`, e); console.log(`  CRASH ${current}: ${e && e.stack || e}`); process.exit(1); });
for (const f of files) {
  current = path.basename(f);
  let mod;
  try { mod = await import(pathToFileURL(f).href); } catch (e) { ghNote(`load ${current}`, e); throw e; }
  const name = path.basename(f);
  for (const t of mod.tests || []) {
    if (SMOKE && slowSet.has(`${name}::${t.name}`)) { skipped++; continue; }
    const start = Date.now();
    try {
      await Promise.race([
        Promise.resolve().then(t.fn),
        new Promise((_, rej) => setTimeout(() => rej(new Error(`timed out after ${TEST_MS} ms`)), TEST_MS).unref()),
      ]);
      pass++;
      timings[`${name}::${t.name}`] = Date.now() - start;
      console.log(`  ok   ${name} :: ${t.name} (${Date.now() - start} ms)`);
    } catch (e) {
      fail++;
      console.log(`  FAIL ${name} :: ${t.name}\n       ${String(e && e.stack || e).split('\n').slice(0, 4).join('\n       ')}`);
      // on GitHub Actions, also an annotation (readable on the run page without signing in)
      if (process.env.GITHUB_ACTIONS) console.log(`::error title=${name}::${t.name} :: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' | ').replace(/[\r\n%]/g, ' ')}`);
    }
  }
}
console.log(`\n${pass} passed, ${fail} failed${SMOKE ? `, ${skipped} slow skipped (smoke)` : ''} in ${Date.now() - t0} ms`);
if (RECORD && !filters.length && !SMOKE && !fail) {
  const slow = Object.fromEntries(Object.entries(timings).filter(([, ms]) => ms > SMOKE_CAP_MS).sort());
  fs.writeFileSync(TIMES_FILE, JSON.stringify({ note: `tests over ${SMOKE_CAP_MS} ms in the last recorded full run; node qa/run.mjs --smoke skips them`, recorded_at: new Date().toISOString(), cap_ms: SMOKE_CAP_MS, tests: pass, slow }, null, 1) + '\n');
  console.log(`  recorded ${Object.keys(slow).length} slow tests to ${TIMES_FILE}`);
}
console.log(`REALMS_QA: pass=${pass} fail=${fail}${SMOKE ? ` skipped=${skipped} mode=smoke` : ''}`);
process.exit(fail ? 1 : 0);
