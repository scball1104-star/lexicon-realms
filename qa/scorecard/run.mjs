// The Realms Scorecard: one command, one JSON plus one HTML page (docs/roadmap/ROADMAP.md, "1.0 targets").
//
//   node qa/scorecard/run.mjs                          smoke tests, builds2 gate, perf on RTX and Intel (6 views each)
//   node qa/scorecard/run.mjs --full                   the full test suite instead of the smoke gate (10+ minutes)
//   node qa/scorecard/run.mjs --baseline <json>        also compare with an earlier scorecard; flags every number that got worse
//   node qa/scorecard/run.mjs --compare <a.json> <b.json>   compare two existing scorecards only (b against baseline a), no runs
//   options: --gpus rtx,intel[,swift]   --views title,town,field,dungeon,combat,phone   --secs 5   --skip tests,builds2,perf
//            --dev   measure the repo's plain files (the dev site) instead of the built site (load lane, 2026-11-28)
//
// Writes qa/out/scorecard/<yyyymmdd-hhmmss Eastern>.json and rewrites qa/out/scorecard/index.html (the latest run plus a
// history of every JSON in the folder). Every step has a time ceiling. The perf step is qa/scorecard/perf_probe.py
// (Python Playwright): its own server on a free port, a nonce check that the server is serving this tree, one retry per
// view for this PC's socket-exhaustion flakes (recorded), and the WebGL renderer string for every number.
//
// Exit 0 when every step ran and (with a baseline) nothing got worse; 1 otherwise. A missed 1.0 target is reported, not
// an exit 1 (several are missed today by design). Prints
// SCORECARD_DONE: json=<path> steps_failed=<n> targets_ok=<n>/<m> regressions=<n|none> (machine-read sentinel).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..', '..');
const OUT = path.join(ROOT, 'qa', 'out', 'scorecard');
const MIN = 60000;

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opt[k] = argv[++i]; else opt[k] = true; } else pos.push(a);
  }
  return { pos, opt };
}

function eastern(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const off = Math.round((local - Math.floor(d.getTime() / 1000) * 1000) / 60000), a = Math.abs(off);
  return { iso: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${off < 0 ? '-' : '+'}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`, stamp: `${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}` };
}

function run(cmd, args, timeoutMs, label) {
  const t0 = Date.now();
  console.log(`[scorecard] ${label}: ${cmd} ${args.join(' ')} (ceiling ${Math.round(timeoutMs / MIN)} min)`);
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  const out = (r.stdout || '') + (r.stderr || '');
  const timedOut = !!(r.error && r.error.code === 'ETIMEDOUT');
  return { code: r.status, timedOut, error: r.error && !timedOut ? String(r.error.message) : null, sec: Math.round((Date.now() - t0) / 100) / 10, out };
}

const tail = (s, n = 15) => s.split(/\r?\n/).filter(Boolean).slice(-n).join('\n');

function stepTests(full) {
  const r = run(process.execPath, ['qa/run.mjs', ...(full ? [] : ['--smoke'])], (full ? 45 : 6) * MIN, full ? 'tests (full)' : 'tests (smoke)');
  const m = r.out.match(/REALMS_QA: pass=(\d+) fail=(\d+)(?: skipped=(\d+))?/);
  const fails = r.out.split(/\r?\n/).filter((l) => /^\s+FAIL /.test(l)).map((l) => l.trim()).slice(0, 20);
  return { ran: !!m, mode: full ? 'full' : 'smoke', pass: m ? +m[1] : null, fail: m ? +m[2] : null, skipped: m && m[3] ? +m[3] : 0, sec: r.sec, exit: r.code, timedOut: r.timedOut, failures: fails, tail: m ? '' : tail(r.out) };
}

function stepBuilds2() {
  const r = run(process.execPath, ['qa/sim/builds2.mjs'], 20 * MIN, 'builds2 balance gate');
  const m = r.out.match(/BUILDS2_DONE: (.*)$/m);
  const kv = m ? Object.fromEntries(m[1].trim().split(/\s+/).map((x) => x.split('='))) : {};
  return { ran: !!m, gate: kv.gate || null, sentinel: m ? m[0] : null, sec: r.sec, exit: r.code, timedOut: r.timedOut, tail: m ? '' : tail(r.out) };
}

// the site the perf step measures: by default the built site (tools/build/build_site.mjs into qa/out/site), the files
// GitHub Pages serves, so the load numbers count what a player downloads; --dev measures the repo's plain files instead
function stepSite(opt) {
  if (opt.dev) return { site: 'dev' };
  const r = run(process.execPath, ['tools/build/build_site.mjs', '--out', 'qa/out/site'], 5 * MIN, 'site build');
  const m = r.out.match(/SITE_BUILD_DONE: .*$/m);
  return { site: m ? 'qa/out/site' : null, sentinel: m ? m[0] : null, sec: r.sec, exit: r.code, timedOut: r.timedOut, tail: m ? '' : tail(r.out) };
}

function stepPerf(opt, stamp, site) {
  const tmp = path.join(OUT, `.perf_${stamp}.json`);
  const args = ['qa/scorecard/perf_probe.py', '--out', tmp, '--gpus', String(opt.gpus || 'rtx,intel'), '--secs', String(opt.secs || 5)];
  if (opt.views) args.push('--views', String(opt.views));
  if (site && site.site && site.site !== 'dev') args.push('--site', site.site);
  if (site && !site.site) return { ran: false, error: 'the site build failed', log: (site.tail || '').split(/\r?\n/) };
  const r = run(process.env.PYTHON || 'python', args, 40 * MIN, 'perf probe');
  const m = r.out.match(/PERF_PROBE_DONE: views=(\d+) ok=(\d+) retries=(\d+)/);
  let data = null;
  try { data = JSON.parse(fs.readFileSync(tmp, 'utf8')); fs.unlinkSync(tmp); } catch { /* reported below */ }
  return { ran: !!(m && data), views: m ? +m[1] : null, ok: m ? +m[2] : null, retries: m ? +m[3] : null, sec: r.sec, exit: r.code, timedOut: r.timedOut, log: r.out.split(/\r?\n/).filter(Boolean).slice(-60), ...(data || {}) };
}

// ---- 1.0 targets (docs/roadmap/ROADMAP.md): { id, label, value, target, ok, better }
const DESK = ['title', 'town', 'field', 'dungeon', 'combat'];
function targets(sc) {
  const T = [];
  const add = (id, label, value, target, ok, better) => T.push({ id, label, value, target, ok: value == null ? null : ok, better });
  if (sc.tests) add('tests.fail', `tests failed (${sc.tests.mode})`, sc.tests.fail, '0', sc.tests.fail === 0, 'lower');
  if (sc.builds2) add('builds2.gate', 'builds2 balance gate', sc.builds2.gate, 'pass', sc.builds2.gate === 'pass', 'pass');
  const P = (sc.perf && sc.perf.profiles) || {};
  for (const [prof, e] of Object.entries(P)) {
    for (const [v, r] of Object.entries(e.views || {})) {
      if (!r.ok) { add(`${prof}.${v}.ran`, `${prof} ${v}: view ran`, false, 'ran', false, 'pass'); continue; }
      if (prof === 'rtx' && DESK.includes(v)) { add(`${prof}.${v}.fps`, `RTX ${v} fps (1080p)`, r.fps, '60+', r.fps >= 60, 'higher'); add(`${prof}.${v}.p95ms`, `RTX ${v} p95 frame ms`, r.p95ms, 'under 20', r.p95ms < 20, 'lower'); }
      if (prof === 'intel' && DESK.includes(v)) add(`${prof}.${v}.fps`, `Intel ${v} fps (1080p)`, r.fps, '40+', r.fps >= 40, 'higher');
      if (v === 'phone' && prof !== 'swift') add(`${prof}.phone.fps`, `${prof === 'rtx' ? 'RTX' : 'Intel'} phone 844x390 fps`, r.fps, '50+', r.fps >= 50, 'higher');
      add(`${prof}.${v}.errors`, `${prof} ${v}: console errors`, r.consoleErrors, '0', r.consoleErrors === 0, 'lower');
    }
  }
  const first = Object.values(P).map((e) => e.views && e.views.title).find((r) => r && r.ok);
  if (first) {
    add('load.gzipMB', 'first load MB (title, gzip estimate)', first.gzipEstMB, 'under 8', first.gzipEstMB < 8, 'lower');
    add('load.rawMB', 'first load MB (title, raw local)', first.transferMB, 'n/a', null, 'lower');
    add('load.requests', 'first load requests (title)', first.requests, 'n/a', null, 'lower');
  }
  return T;
}

// ---- compare: every target with a number that moved the wrong way past its noise allowance
function compare(base, cur) {
  const B = Object.fromEntries((base.targets || []).map((t) => [t.id, t])), out = [];
  for (const t of cur.targets || []) {
    const b = B[t.id];
    if (!b || b.value == null) continue;
    let worse = false, why = '';
    if (t.better === 'pass') { worse = b.value === 'pass' || b.value === true ? !(t.value === 'pass' || t.value === true) : false; why = `${b.value} -> ${t.value}`; }
    else if (t.value == null) { worse = true; why = `${b.value} -> no value`; }
    else if (t.better === 'higher') {
      const allow = /fps/.test(t.id) ? 2 : 0;          // plan: no view drops more than 2 fps
      worse = t.value < b.value - allow; why = `${b.value} -> ${t.value}`;
    } else if (t.better === 'lower') {
      const allow = /p95ms/.test(t.id) ? Math.max(2, b.value * 0.1) : /MB/.test(t.id) ? 0.1 : 0;
      worse = t.value > b.value + allow; why = `${b.value} -> ${t.value}`;
    }
    if (worse) out.push({ id: t.id, label: t.label, base: b.value, now: t.value, why });
  }
  return out;
}

// ---- HTML: the latest run, its targets, the perf table, and a history of every scorecard JSON in the folder
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function html(sc, file) {
  const hist = fs.readdirSync(OUT).filter((f) => /^\d{8}-\d{6}\.json$/.test(f)).sort().reverse().map((f) => {
    try { const j = JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8')); const t = j.targets || []; return { f, at: j.at, sha: j.sha, ok: t.filter((x) => x.ok === true).length, n: t.filter((x) => x.ok != null).length, reg: j.regressions ? j.regressions.length : null }; } catch { return { f }; }
  });
  const badge = (ok) => (ok === true ? '<span class="ok">met</span>' : ok === false ? '<span class="bad">missed</span>' : '<span class="na">info</span>');
  const rows = (sc.targets || []).map((t) => `<tr><td>${esc(t.label)}</td><td class="num">${esc(t.value)}</td><td>${esc(t.target)}</td><td>${badge(t.ok)}</td></tr>`).join('');
  let perf = '';
  for (const [prof, e] of Object.entries((sc.perf && sc.perf.profiles) || {})) {
    perf += `<h3>${esc(prof)}: <code>${esc(e.renderer)}</code></h3><div class="scroll"><table><tr><th>view</th><th>fps</th><th>p95 ms</th><th>max ms</th><th>uncapped fps</th><th>draw calls</th><th>requests</th><th>raw MB</th><th>gzip MB est.</th><th>errors</th><th>tries</th><th>renderer</th></tr>`;
    for (const [v, r] of Object.entries(e.views || {})) {
      perf += r.ok ? `<tr><td>${esc(v)}</td><td class="num">${esc(r.fps)}</td><td class="num">${esc(r.p95ms)}</td><td class="num">${esc(r.maxms)}</td><td class="num">${esc(r.uncapped && r.uncapped.uncappedFps)}</td><td class="num">${esc(r.uncapped && r.uncapped.calls)}</td><td class="num">${esc(r.requests)}</td><td class="num">${esc(r.transferMB)}</td><td class="num">${esc(r.gzipEstMB)}</td><td class="num">${esc(r.consoleErrors)}</td><td class="num">${esc(r.attempts)}${r.retryReason ? ` <span class="na" title="${esc(r.retryReason)}">retried</span>` : ''}</td><td class="small">${esc(r.renderer)}</td></tr>`
        : `<tr><td>${esc(v)}</td><td colspan="11"><span class="bad">failed after ${esc(r.attempts)} tries</span>: ${esc(r.error)}</td></tr>`;
    }
    perf += '</table></div>';
  }
  const reg = sc.regressions == null ? '<p>No baseline given.</p>' : sc.regressions.length ? `<ul>${sc.regressions.map((r) => `<li class="bad">${esc(r.label)}: ${esc(r.why)}</li>`).join('')}</ul>` : `<p class="ok">Nothing got worse than ${esc(sc.baseline)}.</p>`;
  const histRows = hist.map((h) => `<tr><td><a href="${esc(h.f)}">${esc(h.f)}</a></td><td>${esc(h.at)}</td><td><code>${esc(h.sha)}</code></td><td class="num">${esc(h.ok)}/${esc(h.n)}</td><td class="num">${h.reg == null ? '' : esc(h.reg)}</td></tr>`).join('');
  const steps = ['tests', 'builds2', 'perf'].map((k) => sc[k] ? `<li><b>${k}</b>: ${sc[k].ran ? 'ran' : '<span class="bad">did not finish</span>'} in ${esc(sc[k].sec)} s${sc[k].timedOut ? ' (timed out)' : ''}</li>` : `<li><b>${k}</b>: skipped</li>`).join('');
  const siteLi = sc.site ? `<li><b>site measured</b>: ${sc.site.site === 'dev' ? 'the plain repo files (--dev)' : sc.site.sentinel ? `the built site, <code>${esc(sc.site.sentinel)}</code>` : '<span class="bad">the site build failed</span>'}</li>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Realms Scorecard</title><style>
:root{--bg:#f7f6f2;--fg:#1d1c1a;--mut:#6b6860;--line:#dcd8cc;--ok:#1f7a3a;--bad:#b3261e;--card:#fff}
@media (prefers-color-scheme: dark){:root{--bg:#151514;--fg:#ecebe6;--mut:#a29f96;--line:#33322f;--ok:#6fcf8a;--bad:#ff8a80;--card:#1e1e1c}}
body{background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,sans-serif;margin:0;padding:16px;max-width:1200px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:24px 0 8px}h3{font-size:14px;margin:16px 0 6px;font-weight:600}
table{border-collapse:collapse;background:var(--card);width:100%}td,th{border:1px solid var(--line);padding:4px 8px;text-align:left;vertical-align:top}
th{font-weight:600}.num{text-align:right;font-variant-numeric:tabular-nums}.ok{color:var(--ok)}.bad{color:var(--bad)}.na,.small,.mut{color:var(--mut)}.small{font-size:12px}
.scroll{overflow-x:auto}code{font-size:12px}</style></head><body>
<h1>Realms Scorecard</h1><p class="mut">${esc(sc.at)} (Eastern), tree <code>${esc(sc.sha)}</code>${sc.dirty ? ' with uncommitted changes' : ''}, ${esc(path.basename(file))}</p>
<ul>${steps}${siteLi}</ul>
<h2>1.0 targets</h2><div class="scroll"><table><tr><th>check</th><th>value</th><th>target</th><th></th></tr>${rows}</table></div>
<h2>Compared with the baseline</h2>${reg}
<h2>Frame rate and load, per GPU</h2><p class="mut">Desktop views at 1920x1080, phone at 844x390 dpr 2 with touch. fps and p95 from a ${esc(sc.perf && sc.perf.secs)} s rAF window after the world settles; uncapped is the renderer's back-to-back probe. Raw MB is what the local server sent (no compression); gzip MB is an estimate of the same files from GitHub Pages. This PC is shared: numbers taken while it was busy run low.</p>${perf || '<p>Perf step skipped.</p>'}
<h2>History</h2><div class="scroll"><table><tr><th>file</th><th>at</th><th>tree</th><th>targets met</th><th>regressions</th></tr>${histRows}</table></div>
</body></html>
`;
}

// ---- main
const { pos, opt } = parseArgs(process.argv.slice(2));
fs.mkdirSync(OUT, { recursive: true });
if (opt.compare) {
  const a = JSON.parse(fs.readFileSync(String(opt.compare), 'utf8')), b = JSON.parse(fs.readFileSync(pos[0], 'utf8'));
  const r = compare(a, b);
  for (const x of r) console.log(`WORSE ${x.label}: ${x.why}`);
  console.log(`SCORECARD_DONE: json=${pos[0]} steps_failed=0 targets_ok=- regressions=${r.length}`);
  process.exit(r.length ? 1 : 0);
}
const skip = new Set(String(opt.skip || '').split(',').filter(Boolean));
const now = eastern();
const git = (args) => { const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', timeout: 20000 }); return r.status === 0 ? r.stdout.trim() : null; };
const sc = { schema: 1, at: now.iso, sha: git(['rev-parse', '--short', 'HEAD']), dirty: !!git(['status', '--porcelain']), host: os.hostname(), cpus: os.cpus().length, args: process.argv.slice(2) };
const smi = spawnSync('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used', '--format=csv,noheader'], { encoding: 'utf8', timeout: 15000 });
sc.gpuLoadBefore = smi.status === 0 ? smi.stdout.trim() : null;
if (!skip.has('tests')) sc.tests = stepTests(!!opt.full);
if (!skip.has('builds2')) sc.builds2 = stepBuilds2();
if (!skip.has('perf')) { sc.site = stepSite(opt); sc.perf = stepPerf(opt, now.stamp, sc.site); }
sc.targets = targets(sc);
if (opt.baseline) {
  sc.baseline = String(opt.baseline);
  try { sc.regressions = compare(JSON.parse(fs.readFileSync(sc.baseline, 'utf8')), sc); } catch (e) { sc.regressions = null; sc.baselineError = String(e.message); }
}
const file = path.join(OUT, `${now.stamp}.json`);
fs.writeFileSync(file, JSON.stringify(sc, null, 1) + '\n');
fs.writeFileSync(path.join(OUT, 'index.html'), html(sc, file));
const stepsFailed = ['tests', 'builds2', 'perf'].filter((k) => sc[k] && !sc[k].ran).length + (sc.perf && sc.perf.ran && sc.perf.ok !== sc.perf.views ? 1 : 0);
const met = sc.targets.filter((t) => t.ok === true).length, graded = sc.targets.filter((t) => t.ok != null).length;
console.log('\n[scorecard] targets:');
for (const t of sc.targets) console.log(`  ${t.ok === true ? 'met   ' : t.ok === false ? 'MISSED' : 'info  '} ${t.label}: ${t.value} (target ${t.target})`);
if (sc.regressions) for (const r of sc.regressions) console.log(`  WORSE  ${r.label}: ${r.why}`);
console.log(`[scorecard] wrote ${path.relative(ROOT, file)} and qa/out/scorecard/index.html`);
console.log(`SCORECARD_DONE: json=${path.relative(ROOT, file).replace(/\\/g, '/')} steps_failed=${stepsFailed} targets_ok=${met}/${graded} regressions=${sc.regressions ? sc.regressions.length : 'none'}`);
process.exit(stepsFailed || (sc.regressions && sc.regressions.length) || (opt.baseline && !sc.regressions) ? 1 : 0);
