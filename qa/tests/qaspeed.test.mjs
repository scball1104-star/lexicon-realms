// qa/run.mjs runs test files side by side (lane qaspeed 2026-12-27). This copies the runner into a temp folder next to
// a few small test files and runs it three ways (default parallel, --jobs 2, --serial). Each must give the same counts
// and the same per-test results, name the broken test in a FAIL line, keep each file's lines together even when two
// files print at the same moment, run the SERIAL_ONLY file after the others, and end with the REALMS_QA sentinel.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.join(here, '..', 'run.mjs');
const CEILING = 30000;

const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
// two files that print a line every 40 ms for a while: run side by side unbuffered, their lines would interleave
const chatty = (tag) => `export const tests = [\n  { name: '${tag} talks', async fn() { for (let i = 0; i < 8; i++) { console.log('${tag} line ' + i); await new Promise((r) => setTimeout(r, 40)); } } },\n  { name: '${tag} after', fn() {} },\n];\n`;

export const tests = [
  {
    name: 'runner: parallel, --jobs 2 and --serial give the same results; a broken test is a FAIL by name; each file prints as one block; SERIAL_ONLY runs last',
    fn() {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lr_qaspeed-'));
      try {
        fs.mkdirSync(path.join(tmp, 'qa', 'tests'), { recursive: true });
        fs.mkdirSync(path.join(tmp, 'qa', 'sim'), { recursive: true });
        fs.copyFileSync(RUNNER, path.join(tmp, 'qa', 'run.mjs'));
        fs.writeFileSync(path.join(tmp, 'qa', 'tests', 'p_one.test.mjs'), chatty('p_one'));
        fs.writeFileSync(path.join(tmp, 'qa', 'tests', 'p_two.test.mjs'), chatty('p_two'));
        fs.writeFileSync(path.join(tmp, 'qa', 'sim', 'q_broken.test.mjs'),
          "export const tests = [\n  { name: 'q fine', fn() {} },\n  { name: 'q broken on purpose', fn() { throw new Error('broken on purpose'); } },\n];\n");
        // a name on the runner's SERIAL_ONLY list: in parallel mode it must run after every other file
        fs.writeFileSync(path.join(tmp, 'qa', 'tests', 'cloud_live.test.mjs'), "export const tests = [{ name: 'serial only', fn() {} }];\n");
        const env = { ...process.env };
        delete env.REALMS_QA_CHILD; delete env.REALMS_QA_RESUME; delete env.REALMS_QA_FILES; delete env.GITHUB_ACTIONS;
        const results = {};
        for (const [mode, args] of [['parallel', []], ['jobs2', ['--jobs', '2']], ['serial', ['--serial']]]) {
          const r = spawnSync(process.execPath, [path.join(tmp, 'qa', 'run.mjs'), ...args], { cwd: tmp, env, encoding: 'utf8', timeout: CEILING, windowsHide: true });
          const out = (r.stdout || '') + (r.stderr || '');
          const lines = out.split(/\r?\n/);
          const tail = lines.slice(-14).join('\n');
          ok(!(r.error && r.error.code === 'ETIMEDOUT'), `${mode}: the runner never finished\n${tail}`);
          ok(/^6 passed, 1 failed in \d+ ms$/m.test(out), `${mode}: summary line wrong\n${tail}`);
          ok(/^REALMS_QA: pass=6 fail=1$/.test(out.trimEnd().split(/\r?\n/).pop()), `${mode}: REALMS_QA is not the last line, or its counts are wrong\n${tail}`);
          ok(r.status === 1, `${mode}: exit code ${r.status}, want 1`);
          ok(new RegExp('^ {2}FAIL q_broken\\.test\\.mjs :: q broken on purpose\\r?\\n {7}Error: broken on purpose', 'm').test(out), `${mode}: no FAIL line naming the broken test\n${tail}`);
          // each chatty file's lines (its own prints and its ok lines) form one unbroken run of lines
          for (const tag of ['p_one', 'p_two']) {
            const at = lines.map((l, i) => (l.includes(tag) ? i : -1)).filter((i) => i >= 0);
            ok(at.length === 10 && at[at.length - 1] - at[0] === at.length - 1, `${mode}: ${tag} lines are not one block (at lines ${at.join(',')})\n${out}`);
          }
          if (mode !== 'serial') {
            const serialAt = lines.findIndex((l) => l.includes('cloud_live.test.mjs :: serial only'));
            const lastOther = Math.max(...lines.map((l, i) => (/^ {2}(ok |FAIL) (p_|q_)/.test(l) ? i : -1)));
            ok(serialAt > lastOther, `${mode}: the SERIAL_ONLY file did not run after the parallel files\n${out}`);
          }
          results[mode] = lines.filter((l) => /^ {2}(ok {3}|FAIL )/.test(l)).map((l) => l.replace(/ \(\d+ ms\)$/, '')).sort().join('\n');
        }
        ok(results.parallel === results.serial && results.jobs2 === results.serial, `per-test results differ between modes\n${JSON.stringify(results, null, 1)}`);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  },
];
