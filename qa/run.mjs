// Test runner. No dependencies. Runs every qa/tests/*.test.mjs (or the files named on the command line).
//
//   node qa/run.mjs                 all tests, test FILES side by side in worker processes (see "Parallel" below)
//   node qa/run.mjs determinism     only files whose name contains "determinism"
//   node qa/run.mjs --serial        one process runs every file in order, as before lane qaspeed (same as --jobs 1)
//   node qa/run.mjs --jobs 4        at most 4 files at once (default max(2, cores - 2))
//   node qa/run.mjs --smoke         the fast gate (every merge, about 1 minute): every test except those listed slow in
//                                   qa/smoke_times.json (over SMOKE_CAP_MS in the last recorded full run). A test that is
//                                   not listed (a new one) runs. The full suite (no flag) is the gate before every push.
//   node qa/run.mjs --record-times  a full serial run that, when every test passes, rewrites qa/smoke_times.json from this run's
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
//   is a hang guard, not a speed gate.
//
// Parallel (lane qaspeed 2026-12-27): by default each test file runs in its own child (the same child as above, given
// its one file in env REALMS_QA_FILES), up to JOBS at once, longest file first (last measured time, kept in the temp
// folder; else qa/smoke_times.json). A child's stdout and stderr go to a file, printed as one block when that file is
// done, so a file's lines stay together (files appear in the order they finish). The files in SERIAL_ONLY run after the
// parallel batch, one at a time, with nothing beside them. The summary and REALMS_QA lines are the same in both modes.
// A crash (a file that will not load, a stray rejection) stops the run as it always has: no REALMS_QA line, and the
// runner names the file that was running and the process's exit code.
//
// After the last test a child waits for leftover work (up to DRAIN_MS, env REALMS_QA_DRAIN_MS, or until nothing is
// left): an unhandled rejection or a thrown timer then is a FAIL "<file> :: (after its last test)", not a pass. Lane
// qaspeed fix 1: with a child per file, every file's last test is a "last test" (the old runner exited at once after it).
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
// Files that must not run beside another file. Each needs its reason; add one only for a test that touches something
// shared (a fixed port, a file in the repo, a machine-wide resource) or that times itself. Run after the parallel batch.
const SERIAL_ONLY = {
  'cloud_live.test.mjs': 'writes a temp copy of src/ui/backup.js into src/ui/ while it runs; tests that list and read src/ could see it or lose it mid-read',
};
const argv = process.argv.slice(2);
let jobsArg = null;
const rest = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--jobs') jobsArg = argv[++i] ?? '';
  else if (argv[i].startsWith('--jobs=')) jobsArg = argv[i].slice(7);
  else rest.push(argv[i]);
}
const SMOKE = rest.includes('--smoke'), RECORD = rest.includes('--record-times');
const filters = rest.filter((a) => !a.startsWith('--'));
const CORES = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
// --record-times runs serially so its timings mean what earlier recordings meant (a busy PC slows every test)
const JOBS = rest.includes('--serial') || RECORD ? 1 : jobsArg !== null ? Math.floor(+jobsArg) : Math.max(2, CORES - 2);
const TIMES_FILE = path.join(here, 'smoke_times.json');
// last measured ms per test file (only the order of the parallel batch reads it; a missing or bad file changes nothing else)
const FILE_MS_CACHE = process.env.REALMS_QA_FILE_MS_CACHE || path.join(os.tmpdir(), 'realms_qa_file_ms.json');
const DRAIN_MS = Math.max(0, +(process.env.REALMS_QA_DRAIN_MS ?? 2000) || 0);
// set only in the child this file starts; read once and removed, so a test that runs qa/run.mjs itself gets a normal run
const CHILD_LOG = process.env.REALMS_QA_CHILD, RESUME = process.env.REALMS_QA_RESUME || '0:0', CHILD_FILES = process.env.REALMS_QA_FILES;
delete process.env.REALMS_QA_CHILD; delete process.env.REALMS_QA_RESUME; delete process.env.REALMS_QA_FILES;
let slowSet = new Set();
if (SMOKE) {
  try { slowSet = new Set(Object.keys(JSON.parse(fs.readFileSync(TIMES_FILE, 'utf8')).slow || {})); } catch (e) { if (!CHILD_LOG) console.log(`  smoke: no usable ${TIMES_FILE} (${e.message}); running every test`); }
}
const allFiles = DIRS.flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs') && (!filters.length || filters.some((x) => f.includes(x)))).sort().map((f) => path.join(dir, f)));
const files = CHILD_LOG && CHILD_FILES ? JSON.parse(CHILD_FILES) : allFiles;
// on GitHub Actions, a crash outside a test (a file that will not load, a stray rejection) is an annotation too
const ghNote = (title, e) => { if (process.env.GITHUB_ACTIONS) console.log(`::error title=${title}::${String(e && e.stack || e).split('\n').slice(0, 4).join(' | ').replace(/[\r\n%]/g, ' ')}`); };

if (!CHILD_LOG && !(JOBS >= 1)) { console.log(`run.mjs: --jobs wants a whole number of 1 or more (got "${jobsArg}")`); process.exit(2); }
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
  let current = 'run.mjs', draining = false, lastFi = 0;
  // while draining (after the last test) an error is a FAIL of the last file (record F) and the drain goes on
  const late = (kind, e) => {
    console.log(`  FAIL ${current} :: (after its last test)\n       ${kind}: ${String(e && e.stack || e).split('\n').slice(0, 4).join('\n       ')}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::error title=${current}::(after its last test) :: ${kind}: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' | ').replace(/[\r\n%]/g, ' ')}`);
    put({ k: 'F', fi: lastFi, key: `${current}::(after its last test)` });
  };
  process.on('uncaughtException', (e) => { if (draining) return late('uncaught exception', e); ghNote(`uncaught in ${current}`, e); console.log(`  CRASH ${current}: ${e && e.stack || e}`); process.exit(1); });
  process.on('unhandledRejection', (e) => { if (draining) return late('unhandled rejection', e); ghNote(`unhandled rejection in ${current}`, e); console.log(`  CRASH ${current}: ${e && e.stack || e}`); process.exit(1); });
  let lastLen = 0;
  for (let fi = rf; fi < files.length; fi++) {
    const f = files[fi];
    current = path.basename(f);
    const name = path.basename(f);
    put({ k: 'L', fi, file: name, t: Date.now() });
    let mod;
    try { mod = await import(pathToFileURL(f).href); } catch (e) { ghNote(`load ${current}`, e); throw e; }
    const list = mod.tests || [];
    lastFi = fi; lastLen = list.length;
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
  if (files.length && DRAIN_MS) {
    // leftover work of the last test (a timer, an unawaited promise): wait until the event loop is empty or DRAIN_MS.
    // An S record, so the wall clock guard covers a leftover timer that never yields; D ends it.
    draining = true;
    const d0 = Date.now();
    put({ k: 'S', fi: lastFi, ti: lastLen, file: current, test: '(after its last test)', t: d0 });
    await new Promise((res) => { const t = setTimeout(res, DRAIN_MS); t.unref(); process.once('beforeExit', () => { clearTimeout(t); res(); }); });
    put({ k: 'D', ms: Date.now() - d0 });
  }
  put({ k: 'E', t: Date.now() });
  process.exit(0);
}

// kill the child and anything it started (a test's server or sim); bounded, best effort
function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { timeout: 15000, windowsHide: true, stdio: 'ignore' });
  try { child.kill('SIGKILL'); } catch { /* already gone */ }
}

// The parent: runs the files (one child for all, or one child per file side by side), cuts a test that runs past
// WALL_MS, adds up, prints the summary.
async function runParent() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'realms_qa-'));
  const tot = { pass: 0, fail: 0, skipped: 0 };
  const timings = {}, fileMs = {}, drainMs = { n: 0, ms: 0 };
  const live = new Map();   // child -> its file name(s), for a crash message
  let seq = 0, stopping = false;
  const t0 = Date.now();
  // exit once stdout has taken everything written to it (a pipe may still hold a big block of a file's lines)
  const bye = (code) => {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* temp dir */ }
    setTimeout(() => process.exit(code), 5000);
    process.stdout.write('', () => process.exit(code));
  };
  // stop the run: the other files still running are stopped and named (their lines are not printed)
  const crash = (code) => {
    stopping = true;
    const others = [...live.values()];
    for (const c of live.keys()) killTree(c);
    if (others.length) console.log(`  stopped with it (still running, lines not shown): ${others.join(', ')}`);
    bye(code);
  };
  process.on('uncaughtException', (e) => { console.log(`  CRASH run.mjs: ${e && e.stack || e}`); crash(1); });

  // One job: a child runs `list` (null = every file) from the start; a test past WALL_MS is cut and a fresh child goes
  // on from the next test. buffered: the children's output goes to files and comes back as one string, else it is live.
  // Resolves { code } when a child crashed (the run must stop) or { out } when the job finished.
  async function runJob(list, buffered) {
    let resume = '0:0';
    const out = [];
    const say = (s) => { if (buffered) out.push(s + '\n'); else console.log(s); };
    for (;;) {
      const id = seq++;
      const log = path.join(tmp, `child${id}.log`), outFile = path.join(tmp, `child${id}.out`);
      fs.writeFileSync(log, '');
      const logFd = fs.openSync(log, 'r');
      const outFd = buffered ? fs.openSync(outFile, 'w') : null;
      const env = { ...process.env, REALMS_QA_CHILD: log, REALMS_QA_RESUME: resume };
      if (list) env.REALMS_QA_FILES = JSON.stringify(list);
      const child = fork(fileURLToPath(import.meta.url), argv, { env, stdio: buffered ? ['ignore', outFd, outFd, 'ipc'] : 'inherit' });
      live.set(child, list ? list.map((f) => path.basename(f)).join(', ') : 'every file');
      const res = await new Promise((resolve) => {
        let off = 0, rest = '', cur = null, ended = false, cut = null, lastL = null, at = null;
        const read = () => {
          let buf;
          try { const size = fs.fstatSync(logFd).size; buf = Buffer.alloc(Math.max(0, size - off)); off += fs.readSync(logFd, buf, 0, buf.length, off); } catch { return; }
          const lines = (rest + buf.toString('utf8')).split('\n');
          rest = lines.pop();
          for (const line of lines) {
            if (!line) continue;
            const r = JSON.parse(line);
            if ((r.k === 'L' || r.k === 'E') && lastL) { fileMs[lastL.file] = (fileMs[lastL.file] || 0) + (r.t - lastL.t); lastL = null; }
            if (r.k === 'L') lastL = r;
            if (r.k === 'L' || r.k === 'S') at = r;
            if (r.k === 'L' || r.k === 'S') cur = r;
            else if (r.k === 'K') { tot.skipped++; cur = null; resume = `${r.fi}:${r.ti + 1}`; }
            else if (r.k === 'R') {
              if (r.ok) { tot.pass++; timings[r.key] = r.ms; } else tot.fail++;
              cur = null; resume = `${r.fi}:${r.ti + 1}`;
            } else if (r.k === 'F') tot.fail++;
            else if (r.k === 'D') { cur = null; drainMs.n++; drainMs.ms += r.ms; }
            else if (r.k === 'E') { ended = true; cur = null; }
          }
        };
        const iv = setInterval(() => {
          read();
          if (cur && !cut && Date.now() - cur.t > WALL_MS) { cut = cur; killTree(child); }
        }, 200);
        child.on('exit', (code, signal) => { clearInterval(iv); read(); resolve({ code, signal, ended, cut, cur, at }); });
      });
      live.delete(child);
      fs.closeSync(logFd);
      if (buffered) { fs.closeSync(outFd); try { out.push(fs.readFileSync(outFile, 'utf8')); } catch { /* nothing printed */ } }
      if (res.ended) return { out: out.join('') };
      if (!res.cut) {
        // the child crashed (it printed CRASH) or was killed from outside: stop the way a crash always stopped the run
        // always say where, even when the child printed nothing (a native crash: Git Bash shows 0xC0000409 as 127)
        const a = res.at, where = a ? `${a.file}${a.k === 'S' ? ` :: ${a.test}` : ' (loading)'}` : (list ? list.map((f) => path.basename(f)).join(', ') : 'before the first file');
        const code = res.code === null ? 'none' : `${res.code}${res.code > 255 || res.code < 0 ? ` (0x${(res.code >>> 0).toString(16).toUpperCase()})` : ''}`;
        say(`  CRASH run.mjs: the test process stopped during ${where}, exit code ${code}${res.signal ? `, signal ${res.signal}` : ''}`);
        return { code: res.code || 1, out: out.join('') };
      }
      const c = res.cur;
      if (c) {
        // still running at the kill (not finished in the last moment): a FAIL, then a fresh child at the next test or file
        tot.fail++;
        const what = c.k === 'S' ? c.test : '(load)';
        const msg = `Error: timed out after ${WALL_MS} ms (wall clock; it never yielded, so the runner stopped its process and goes on with the next ${c.k === 'S' ? 'test' : 'file'})`;
        say(`  FAIL ${c.file} :: ${what}\n       ${msg}`);
        if (process.env.GITHUB_ACTIONS) say(`::error title=${c.file}::${what} :: ${msg}`);
        resume = c.k === 'S' ? `${c.fi}:${c.ti + 1}` : `${c.fi + 1}:0`;
      }
    }
  }

  if (JOBS === 1) {
    const r = await runJob(null, false);
    if (r.code !== undefined) return crash(r.code);
  } else {
    const isSerial = (f) => Object.hasOwn(SERIAL_ONLY, path.basename(f));
    const par = allFiles.filter((f) => !isSerial(f)), ser = allFiles.filter(isSerial);
    // longest first, so the slowest file starts at once and the short ones fill in around it
    let est = {};
    try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(TIMES_FILE, 'utf8')).slow || {})) { const f = k.split('::')[0]; est[f] = (est[f] || 0) + v; } } catch { /* no estimate */ }
    try { est = { ...est, ...JSON.parse(fs.readFileSync(FILE_MS_CACHE, 'utf8')) }; } catch { /* no cache yet */ }
    const ms = (f) => +est[path.basename(f)] || 0;
    par.sort((a, b) => ms(b) - ms(a) || (a < b ? -1 : 1));
    console.log(`  parallel: ${Math.min(JOBS, par.length)} at once over ${par.length} files${ser.length ? `, then serial: ${ser.map((f) => path.basename(f)).join(', ')}` : ''} (--serial for one process)`);
    let next = 0;
    const slot = async () => {
      while (!stopping && next < par.length) {
        const r = await runJob([par[next++]], true);
        if (stopping) return;
        if (r.out) process.stdout.write(r.out);
        if (r.code !== undefined) return crash(r.code);
      }
    };
    await Promise.all(Array.from({ length: Math.min(JOBS, par.length) }, slot));
    if (stopping) return;
    for (const f of ser) {
      const r = await runJob([f], false);
      if (r.code !== undefined) return crash(r.code);
    }
  }
  // remember each file's time for the next run's order (merged: a filtered run keeps the other files' times)
  try {
    let old = {};
    try { old = JSON.parse(fs.readFileSync(FILE_MS_CACHE, 'utf8')); } catch { /* first run */ }
    const tmpCache = `${FILE_MS_CACHE}.${process.pid}`;
    fs.writeFileSync(tmpCache, JSON.stringify({ ...old, ...fileMs }));
    fs.renameSync(tmpCache, FILE_MS_CACHE);
  } catch { /* order only */ }
  const { pass, fail, skipped } = tot;
  // how long children waited for leftover work after their last test (DRAIN_MS each at most)
  if (drainMs.ms >= 1000) console.log(`  drain: ${drainMs.n} files waited ${drainMs.ms} ms in all after their last test`);
  console.log(`\n${pass} passed, ${fail} failed${SMOKE ? `, ${skipped} slow skipped (smoke)` : ''} in ${Date.now() - t0} ms`);
  if (RECORD && !filters.length && !SMOKE && !fail) {
    const slow = Object.fromEntries(Object.entries(timings).filter(([, ms]) => ms > SMOKE_CAP_MS).sort());
    fs.writeFileSync(TIMES_FILE, JSON.stringify({ note: `tests over ${SMOKE_CAP_MS} ms in the last recorded full run; node qa/run.mjs --smoke skips them`, recorded_at: new Date().toISOString(), cap_ms: SMOKE_CAP_MS, tests: pass, slow }, null, 1) + '\n');
    console.log(`  recorded ${Object.keys(slow).length} slow tests to ${TIMES_FILE}`);
  }
  console.log(`REALMS_QA: pass=${pass} fail=${fail}${SMOKE ? ` skipped=${skipped} mode=smoke` : ''}`);
  bye(fail ? 1 : 0);
}
