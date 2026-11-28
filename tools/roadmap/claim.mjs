// Lane lock for the road to 1.0 (docs/roadmap/STATE.md has the schema). No dependencies.
//
//   node tools/roadmap/claim.mjs status [--json]
//   node tools/roadmap/claim.mjs claim <lane> --session <id> [--worktree <path>] [--branch <name>]
//   node tools/roadmap/claim.mjs release <lane> --session <id> [--status todo|verify|done|blocked|waiting_scott] [--force]
//   node tools/roadmap/claim.mjs set <lane> --status <status> [--scorecard <json path or text>]
//
// Which STATE.json: --state <path>, else the REALMS_STATE environment variable, else docs/roadmap/STATE.json in this
// tree. Every worktree has its own copy of the repo file, so sessions that must see each other's claims point at ONE
// shared file (the Director passes REALMS_STATE). Keep that file on D:, not G: (Drive sync lag).
//
// Exit codes: 0 ok; 2 bad usage or unknown lane; 3 the lane is held by another session (the holder is printed; a stale
// claim older than stale_claim_hours, default 12, is reported as STALE and never taken over: release it with --force
// after checking the holder is gone); 4 the state file is locked by another writer for over 10 s.
// Prints CLAIM_DONE: action=<a> lane=<id> result=<ok|held|stale|error> (machine-read sentinel).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const STATUSES = ['todo', 'running', 'verify', 'done', 'blocked', 'waiting_scott'];

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

/** Now as ISO 8601 with the America/New_York offset, e.g. 2026-11-28T08:10:00-05:00. */
export function easternIso(d = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map((p) => [p.type, p.value]));
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offMin = Math.round((local - Math.floor(d.getTime() / 1000) * 1000) / 60000);
  const sign = offMin < 0 ? '-' : '+', a = Math.abs(offMin);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

let heldLock = null;     // the writer lock this process holds (process.exit skips finally blocks, so done() drops it)
function done(action, lane, result, code) {
  if (heldLock) { try { fs.unlinkSync(heldLock); } catch { /* ignore */ } heldLock = null; }
  console.log(`CLAIM_DONE: action=${action} lane=${lane || '-'} result=${result}`);
  process.exit(code);
}

function statePath(opt) {
  return path.resolve(opt.state || process.env.REALMS_STATE || path.join(here, '..', '..', 'docs', 'roadmap', 'STATE.json'));
}

/** A writer lock beside the state file (exclusive create), so two sessions never interleave read-modify-write. */
function withLock(file, fn) {
  const lock = file + '.lock', t0 = Date.now();
  for (;;) {
    try { fs.writeFileSync(lock, `${process.pid} ${new Date().toISOString()}`, { flag: 'wx' }); heldLock = lock; break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 60000) { fs.unlinkSync(lock); continue; } } catch { /* gone already */ }
      if (Date.now() - t0 > 10000) { console.log(`state file is locked by another writer: ${lock}`); done('lock', null, 'error', 4); }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try { return fn(); } finally { if (heldLock) { try { fs.unlinkSync(lock); } catch { /* ignore */ } heldLock = null; } }
}

function load(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function save(file, s, who) {
  s.updated_at = easternIso();
  s.updated_by = who || 'claim.mjs';
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function lanes(s) { return s.phases.flatMap((p) => (p.lanes || []).map((l) => ({ phase: p, lane: l }))); }
function findLane(s, id) { return lanes(s).find((x) => x.lane.id === id) || null; }
// a date-only stamp (no hour recorded) counts from midnight Eastern that day (-05:00; close enough for a 24 h clock)
function ageHours(iso) { const t = Date.parse(/T/.test(String(iso)) ? iso : `${iso}T00:00:00-05:00`); return Number.isFinite(t) ? (Date.now() - t) / 3600000 : null; }
function staleH(s) { return Number(s.stale_claim_hours) || 12; }

function cmdStatus(s, opt) {
  const stale = [], held = [], out = { file: null, phases: [], stale: [], questions: [] };
  for (const p of s.phases) {
    const row = { id: p.id, status: p.status, lanes: [] };
    for (const l of p.lanes || []) {
      const age = l.claim ? ageHours(l.claim.claimed_at) : null;
      const isStale = age != null && age > staleH(s);
      row.lanes.push({ id: l.id, status: l.status, claim: l.claim, ageHours: age == null ? null : +age.toFixed(1), stale: isStale });
      if (l.claim) (isStale ? stale : held).push(l);
    }
    out.phases.push(row);
  }
  for (const q of s.questions || []) {
    let due = null;
    if (q.status === 'open' && !q.money_or_irreversible && q.default_after_hours) {
      const a = ageHours(q.asked_at);
      due = a == null ? null : +(q.default_after_hours - a).toFixed(1);
    }
    out.questions.push({ id: q.id, status: q.status, hoursToDefault: due, askedDateOnly: !/T/.test(String(q.asked_at)), money_or_irreversible: !!q.money_or_irreversible, recommended_default: q.recommended_default });
  }
  out.stale = stale.map((l) => l.id);
  if (opt.json) { console.log(JSON.stringify(out, null, 2)); return; }
  console.log(`state: updated ${s.updated_at} by ${s.updated_by}; live ${s.live && s.live.sha}`);
  for (const p of out.phases) {
    console.log(`\n${p.id} [${p.status}]`);
    for (const l of p.lanes) {
      const c = l.claim ? `  held by ${l.claim.session} since ${l.claim.claimed_at} (${l.ageHours} h)${l.stale ? ' STALE' : ''} ${l.claim.worktree || ''} ${l.claim.branch || ''}` : '';
      console.log(`  ${l.id.padEnd(22)} ${l.status.padEnd(13)}${c}`);
    }
  }
  console.log('\nopen questions:');
  for (const q of out.questions.filter((x) => x.status === 'open')) {
    const when = q.money_or_irreversible ? 'no default (money or cannot be undone): waits for Scott' : q.hoursToDefault == null ? 'default time unknown' : q.hoursToDefault <= 0 ? `default is due (${-q.hoursToDefault} h past)` : `default in ${q.hoursToDefault} h`;
    console.log(`  ${q.id.padEnd(16)} ${when}${q.askedDateOnly && !q.money_or_irreversible ? ' (asked_at has no hour: counted from midnight; check the note)' : ''}${q.recommended_default ? `; default: ${q.recommended_default}` : ''}`);
  }
  if (stale.length) console.log(`\nSTALE claims (over ${staleH(s)} h, reported, not taken over): ${stale.map((l) => `${l.id} by ${l.claim.session}`).join(', ')}`);
}

const { pos, opt } = parseArgs(process.argv.slice(2));
const [action, laneId] = pos;
const file = statePath(opt);
if (!fs.existsSync(file)) { console.log(`no state file at ${file}`); done(action || 'none', laneId, 'error', 2); }

if (!action || action === 'status') {
  cmdStatus(load(file), opt);
  done('status', null, 'ok', 0);
}
if (!['claim', 'release', 'set'].includes(action)) { console.log('usage: claim.mjs status|claim|release|set (see the header)'); done(action, laneId, 'error', 2); }
if (!laneId) { console.log('a lane id is needed'); done(action, null, 'error', 2); }

withLock(file, () => {
  const s = load(file);
  const hit = findLane(s, laneId);
  if (!hit) { console.log(`unknown lane ${laneId}; lanes: ${lanes(s).map((x) => x.lane.id).join(', ')}`); done(action, laneId, 'error', 2); }
  const l = hit.lane;
  const session = opt.session && opt.session !== true ? String(opt.session) : null;
  if (action === 'claim') {
    if (!session) { console.log('--session <id> is needed'); done(action, laneId, 'error', 2); }
    if (l.claim && l.claim.session !== session) {
      const age = ageHours(l.claim.claimed_at);
      const isStale = age != null && age > staleH(s);
      console.log(`${laneId} is held by ${l.claim.session} since ${l.claim.claimed_at} (${age == null ? '?' : age.toFixed(1)} h) in ${l.claim.worktree || '?'} on ${l.claim.branch || '?'}`);
      if (isStale) console.log(`the claim is STALE (over ${staleH(s)} h). Not taken over: check that session is gone, then release it with --force.`);
      done(action, laneId, isStale ? 'stale' : 'held', 3);
    }
    if (['done', 'waiting_scott'].includes(l.status) && !opt.force) { console.log(`${laneId} is ${l.status}; pass --force to claim it anyway`); done(action, laneId, 'error', 2); }
    l.claim = { session, claimed_at: l.claim && l.claim.session === session ? l.claim.claimed_at : easternIso(), worktree: opt.worktree && opt.worktree !== true ? String(opt.worktree) : (l.claim && l.claim.worktree) || null, branch: opt.branch && opt.branch !== true ? String(opt.branch) : (l.claim && l.claim.branch) || null };
    l.status = 'running';
    if (hit.phase.status === 'todo') hit.phase.status = 'running';
    save(file, s, session);
    console.log(`${laneId} claimed by ${session} at ${l.claim.claimed_at}`);
    done(action, laneId, 'ok', 0);
  }
  if (action === 'release') {
    if (!l.claim) { console.log(`${laneId} is not claimed`); done(action, laneId, 'ok', 0); }
    if (l.claim.session !== session && !opt.force) {
      console.log(`${laneId} is held by ${l.claim.session}, not ${session || '(no --session)'}; pass --force to release another session's claim`);
      done(action, laneId, 'held', 3);
    }
    const st = opt.status && opt.status !== true ? String(opt.status) : 'todo';
    if (!STATUSES.includes(st)) { console.log(`status must be one of ${STATUSES.join(', ')}`); done(action, laneId, 'error', 2); }
    console.log(`${laneId} released by ${session || '(forced)'} (was held by ${l.claim.session}); status ${st}`);
    l.claim = null;
    l.status = st;
    save(file, s, session);
    done(action, laneId, 'ok', 0);
  }
  if (action === 'set') {
    const st = opt.status && opt.status !== true ? String(opt.status) : null;
    if (st && !STATUSES.includes(st)) { console.log(`status must be one of ${STATUSES.join(', ')}`); done(action, laneId, 'error', 2); }
    if (l.claim && session && l.claim.session !== session) { console.log(`${laneId} is held by ${l.claim.session}`); done(action, laneId, 'held', 3); }
    if (st) l.status = st;
    if (opt.scorecard && opt.scorecard !== true) l.scorecard = { at: easternIso(), result: String(opt.scorecard) };
    save(file, s, session);
    console.log(`${laneId}: status ${l.status}${l.scorecard ? `, scorecard ${l.scorecard.result}` : ''}`);
    done(action, laneId, 'ok', 0);
  }
});
