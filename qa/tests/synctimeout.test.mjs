// qa/run.mjs cuts a test that never yields (BACKLOG 112, lane synctimeout 2026-12-12). The runner's 20 s ceiling is a
// promise timer, so it could only fire between awaits: a test stuck in a synchronous loop stalled the whole suite.
// This copies qa/run.mjs into a temp folder next to two small test files (one test spins forever, one file spins
// while it loads) and runs it with a short wall clock limit (env REALMS_QA_WALL_MS). It must finish, fail exactly
// those two with a timeout message, still run the tests around them, and keep the REALMS_QA sentinel. On the old
// runner the copy never finishes and this test fails when its own 15 s ceiling kills it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.join(here, '..', 'run.mjs');
const WALL = 1500, CEILING = 15000;

const ok = (cond, msg) => { if (!cond) throw new Error(msg); };

export const tests = [
  {
    name: 'runner: a test that never yields (and a file that never loads) is cut at the wall clock limit as a FAIL with a timeout message; the tests after it still run and REALMS_QA counts them',
    fn() {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lr_synctimeout-'));
      try {
        fs.mkdirSync(path.join(tmp, 'qa', 'tests'), { recursive: true });
        fs.copyFileSync(RUNNER, path.join(tmp, 'qa', 'run.mjs'));
        fs.writeFileSync(path.join(tmp, 'qa', 'tests', 'a_spin.test.mjs'),
          "export const tests = [\n  { name: 'before', fn() {} },\n  { name: 'spins forever', fn() { for (;;) {} } },\n  { name: 'after', fn() {} },\n];\n");
        fs.writeFileSync(path.join(tmp, 'qa', 'tests', 'b_loadspin.test.mjs'),
          "for (;;) {}\nexport const tests = [{ name: 'never reached', fn() {} }];\n");
        fs.writeFileSync(path.join(tmp, 'qa', 'tests', 'c_last.test.mjs'),
          "export const tests = [{ name: 'last', async fn() { await new Promise((r) => setTimeout(r, 10)); } }];\n");
        const env = { ...process.env, REALMS_QA_WALL_MS: String(WALL) };
        delete env.REALMS_QA_CHILD; delete env.REALMS_QA_RESUME; delete env.GITHUB_ACTIONS;
        const t0 = Date.now();
        const r = spawnSync(process.execPath, [path.join(tmp, 'qa', 'run.mjs')], { cwd: tmp, env, encoding: 'utf8', timeout: CEILING, windowsHide: true });
        const sec = (Date.now() - t0) / 1000;
        const out = (r.stdout || '') + (r.stderr || '');
        const tail = out.split(/\r?\n/).slice(-14).join('\n');
        ok(!(r.error && r.error.code === 'ETIMEDOUT'), `the runner never finished: a test that never yields stalled the suite (killed after ${CEILING / 1000} s)\n${tail}`);
        ok(/^ {2}ok {3}a_spin\.test\.mjs :: before \(\d+ ms\)$/m.test(out), `the test before the hang did not pass\n${tail}`);
        ok(new RegExp(`^ {2}FAIL a_spin\\.test\\.mjs :: spins forever\\r?\\n {7}Error: timed out after ${WALL} ms \\(wall clock`, 'm').test(out), `no wall clock timeout FAIL for the spinning test\n${tail}`);
        ok(/^ {2}ok {3}a_spin\.test\.mjs :: after \(\d+ ms\)$/m.test(out), `the test after the hang did not run\n${tail}`);
        ok(new RegExp(`^ {2}FAIL b_loadspin\\.test\\.mjs :: \\(load\\)\\r?\\n {7}Error: timed out after ${WALL} ms \\(wall clock`, 'm').test(out), `no wall clock timeout FAIL for the file that spins while it loads\n${tail}`);
        ok(!/never reached/.test(out), `a test of the file that never loaded ran\n${tail}`);
        ok(/^ {2}ok {3}c_last\.test\.mjs :: last \(\d+ ms\)$/m.test(out), `the file after the hung load did not run\n${tail}`);
        ok(/^3 passed, 2 failed in \d+ ms$/m.test(out), `summary line wrong\n${tail}`);
        ok(/^REALMS_QA: pass=3 fail=2$/m.test(out.trimEnd().split(/\r?\n/).pop()), `REALMS_QA is not the last line, or its counts are wrong\n${tail}`);
        ok(r.status === 1, `exit code ${r.status}, want 1`);
        ok(sec < 2 * (WALL / 1000) + 10, `took ${sec} s`);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  },
];
