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
//
// Two limits (BACKLOG 112, lane synctimeout 2026-12-12):
// - TEST_MS (20 s) is the ceiling between awaits: an async test still pending after it fails, as it always has.
// - WALL_MS (180 s, env REALMS_QA_WALL_MS) is a wall clock limit on every test and every file load, sync or async. A
//   promise timer cannot fire while a test runs synchronously, so the tests run in a child process (this same file,
//   env REALMS_QA_CHILD) that logs each start to a file with a synchronous write; this process watches that log and,
//   when a test runs past WALL_MS, kills the child (and its process tree), counts the test as a FAIL with a timeout
//   message and starts a fresh child at the next test. WALL_MS is wider than TEST_MS on purpose: a few honest
//   synchronous tests run 20 to 50 s on a quiet PC (and up to about 80 s on a busy one) and pass today; the wall limit
//   is a hang guard, not a speed gate. One child runs the whole suite unless a test hangs, so modules load once as before.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fork, spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

const TEST_MS = 20000;
const WALL_MS = Math.max(100, +process.env.REALMS_QA_WALL_MS || 180000);
const here = path.dirname(fileURLToPath(import.meta.url));
// qa/tests (foundation, ui, audio), qa/sim (combat, progression), qa/world (zones, quests, loot, vendors), qa/render (renderer)
const DIRS = ['tests', 'sim', 'world', 'render'].map((d) => path.join(here, d)).filter((d) => fs.existsSync(d));
const SMOKE_CAP_MS = 1000;
const argv = process.argv.slice(2);
const SMOKE = argv.includes('--smoke'), RECORD = argv.includes('--record-times');
const filters = argv.filter((a) => !a.startsWith('--'));
const TIMES_FILE = path.join(here, 'smoke_times.json');
// set only in the child this file starts; read once and removed, so a test that runs qa/run.mjs itself gets a normal run
const CHILD_LOG = process.env.REALMS_QA_CHILD, RESUME = process.env.REALMS_QA_RESUME || '0:0';
delete process.env.REALMS_QA_CHILD; delete process.env.REALMS_QA_RESUME;
let slowSet = new Set();
if (SMOKE) {
  try { slowSet = new Set(Object.keys(JSON.parse(fs.readFileSync(TIMES_FILE, 'utf8')).slow || {})); } catch (e) { if (!CHILD_LOG) console.log(`  smoke: no usable ${TIMES_FILE} (${e.message}); running every test`); }
}
const files = DIRS.flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs') && (!filters.length || filters.some((x) => f.includes(x)))).sort().map((f) => path.join(dir, f)));
// on GitHub Actions, a crash outside a test (a file that will not load, a stray rejection) is an annotation too
const ghNote = (title, e) => { if (process.env.GITHUB_ACTIONS) console.log(`::error title=${title}::${String(e && e.stack || e).split('\n').slice(0, 4).join(' | ').replace(/[\r\n%]/g, ' ')}`); };

if (CHILD_LOG) await runChild();
else await runParent();

// The child: the test loop as it always was, plus one synchronous log line before each file load and test and after
// each result (JSON per line: L load, S start, K smoke skip, R result, E end). It prints the ok / FAIL lines itself.
async function runChild() {
  // one handle for the whole run: opening and closing the file per line added about 15 ms a test on this PC
  const logFd = fs.openSync(CHILD_LOG, 'a');
  const put = (o) => fs.writeSync(logFd, JSON.stringify(o) + '\n');
  // the parent died (killed by a caller's own timeout): stop at the next turn of the event loop rather than run on alone
  process.on('disconnect', () => process.exit(1));
  if (process.channel) process.channel.unref();
  const [rf, rt] = RESUME.split(':').map(Number);
  let current = 'run.mjs';
  process.on('uncaughtException', (e) => { ghNote(`uncaught in ${current}`, e); console.log(`  CRASH ${current}: ${e && e.stack || e}`); process.exit(1); });
  process.on('unhandledRejection', (e) => { ghNote(`unhandled rejection in ${current}`, e); console.log(`  CRASH ${current}: ${e && e.stack || e}`); process.exit(1); });
  for (let fi = rf; fi < files.length; fi++) {
    const f = files[fi];
    current = path.basename(f);
    const name = path.basename(f);
    put({ k: 'L', fi, file: name, t: Date.now() });
    let mod;
    try { mod = await import(pathToFileURL(f).href); } catch (e) { ghNote(`load ${current}`, e); throw e; }
    const list = mod.tests || [];
    for (let ti = fi === rf ? rt : 0; ti < list.length; ti++) {
      const t = list[ti];
      const key = `${name}::${t.name}`;
      if (SMOKE && slowSet.has(key)) { put({ k: 'K', fi, ti }); continue; }
      put({ k: 'S', fi, ti, file: name, test: t.name, t: Date.now() });
      const start = Date.now();
      // the ceiling timer is ref'd (cleared below) so a test whose promise never settles and holds nothing open still
      // fails at TEST_MS; unref'd, node saw an empty event loop and quit the whole run with exit 13 and no REALMS_QA
      let timer;
      try {
        await Promise.race([
          Promise.resolve().then(t.fn),
          new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`timed out after ${TEST_MS} ms`)), TEST_MS); }),
        ]);
        const ms = Date.now() - start;
        console.log(`  ok   ${name} :: ${t.name} (${ms} ms)`);
        put({ k: 'R', fi, ti, ok: 1, ms, key });
      } catch (e) {
        console.log(`  FAIL ${name} :: ${t.name}\n       ${String(e && e.stack || e).split('\n').slice(0, 4).join('\n       ')}`);
        // on GitHub Actions, also an annotation (readable on the run page without signing in)
        if (process.env.GITHUB_ACTIONS) console.log(`::error title=${name}::${t.name} :: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' | ').replace(/[\r\n%]/g, ' ')}`);
        put({ k: 'R', fi, ti, ok: 0, key });
      } finally {
        clearTimeout(timer);
      }
    }
  }
  put({ k: 'E' });
  process.exit(0);
}

// kill the child and anything it started (a test's server or sim); bounded, best effort
function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { timeout: 15000, windowsHide: true, stdio: 'ignore' });
  try { child.kill('SIGKILL'); } catch { /* already gone */ }
}

// The parent: starts the child, watches its log, cuts a test that runs past WALL_MS, adds up, prints the summary.
async function runParent() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'realms_qa-'));
  let pass = 0, fail = 0, skipped = 0, resume = '0:0', live = null;
  const timings = {};
  const t0 = Date.now();
  const bye = (code) => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* temp dir */ } process.exit(code); };
  process.on('uncaughtException', (e) => { console.log(`  CRASH run.mjs: ${e && e.stack || e}`); if (live) killTree(live); bye(1); });
  for (let n = 0; ; n++) {
    const log = path.join(tmp, `child${n}.log`);
    fs.writeFileSync(log, '');
    const logFd = fs.openSync(log, 'r');
    const child = live = fork(fileURLToPath(import.meta.url), argv, { env: { ...process.env, REALMS_QA_CHILD: log, REALMS_QA_RESUME: resume }, stdio: 'inherit' });
    const res = await new Promise((resolve) => {
      let off = 0, rest = '', cur = null, ended = false, cut = null;
      const read = () => {
        let buf;
        try { const size = fs.fstatSync(logFd).size; buf = Buffer.alloc(Math.max(0, size - off)); off += fs.readSync(logFd, buf, 0, buf.length, off); } catch { return; }
        const lines = (rest + buf.toString('utf8')).split('\n');
        rest = lines.pop();
        for (const line of lines) {
          if (!line) continue;
          const r = JSON.parse(line);
          if (r.k === 'L' || r.k === 'S') cur = r;
          else if (r.k === 'K') { skipped++; cur = null; resume = `${r.fi}:${r.ti + 1}`; }
          else if (r.k === 'R') {
            if (r.ok) { pass++; timings[r.key] = r.ms; } else fail++;
            cur = null; resume = `${r.fi}:${r.ti + 1}`;
          } else if (r.k === 'E') { ended = true; cur = null; }
        }
      };
      const iv = setInterval(() => {
        read();
        if (cur && !cut && Date.now() - cur.t > WALL_MS) { cut = cur; killTree(child); }
      }, 200);
      child.on('exit', (code, signal) => { clearInterval(iv); read(); resolve({ code, signal, ended, cut, cur }); });
    });
    live = null;
    fs.closeSync(logFd);
    if (res.ended) break;
    if (!res.cut) {
      // the child crashed (it printed CRASH) or was killed from outside: stop the way a crash always stopped the run
      if (res.signal) console.log(`  CRASH run.mjs: the test process ended on ${res.signal}`);
      bye(res.code || 1);
    }
    const c = res.cur;
    if (c) {
      // still running at the kill (not finished in the last moment): a FAIL, then a fresh child at the next test or file
      fail++;
      const what = c.k === 'S' ? c.test : '(load)';
      const msg = `Error: timed out after ${WALL_MS} ms (wall clock; it never yielded, so the runner stopped its process and goes on with the next ${c.k === 'S' ? 'test' : 'file'})`;
      console.log(`  FAIL ${c.file} :: ${what}\n       ${msg}`);
      if (process.env.GITHUB_ACTIONS) console.log(`::error title=${c.file}::${what} :: ${msg}`);
      resume = c.k === 'S' ? `${c.fi}:${c.ti + 1}` : `${c.fi + 1}:0`;
    }
  }
  console.log(`\n${pass} passed, ${fail} failed${SMOKE ? `, ${skipped} slow skipped (smoke)` : ''} in ${Date.now() - t0} ms`);
  if (RECORD && !filters.length && !SMOKE && !fail) {
    const slow = Object.fromEntries(Object.entries(timings).filter(([, ms]) => ms > SMOKE_CAP_MS).sort());
    fs.writeFileSync(TIMES_FILE, JSON.stringify({ note: `tests over ${SMOKE_CAP_MS} ms in the last recorded full run; node qa/run.mjs --smoke skips them`, recorded_at: new Date().toISOString(), cap_ms: SMOKE_CAP_MS, tests: pass, slow }, null, 1) + '\n');
    console.log(`  recorded ${Object.keys(slow).length} slow tests to ${TIMES_FILE}`);
  }
  console.log(`REALMS_QA: pass=${pass} fail=${fail}${SMOKE ? ` skipped=${skipped} mode=smoke` : ''}`);
  bye(fail ? 1 : 0);
}
