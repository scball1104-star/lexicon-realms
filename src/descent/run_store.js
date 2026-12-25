// The Long Descent's run record (BACKLOG 219, slice 1): where a run lives while its hero is away. Pure apart from the
// storage object passed in (node tests give a fake one that can die between writes or tear a write).
//
// THE STORAGE SHAPE, and why it is safe (the brief's main risk 1):
//   - The real hero stays in its own slot, `lexicon_realms.chars` (src/ui/save.js), saved at the door BEFORE the run
//     record exists. While the run lives, that slot is LOCKED (createCharStore lock): nothing writes the hero there.
//   - The run lives ONLY here, under its own key `lexicon_realms.descent`, schema v1:
//       { v: 1, runs: { [hid]: run }, best: { [hid]: { floor, cls } } }        hid = '<char id>:<name lowercased>'
//       run = { v: 1, hid, charId, name, cls, look, app, seed, phase: 'live' | 'paused', landing: 1 | 5 | 10, deepest,
//               hero: null | <the run hero's save at its last landing>, door: { zone, x, y },
//               rid?, carry?: [{ item, inst }] (slice 2: up to 2 Deepfound pieces carried in, copies; the real ones never
//               leave the hero's slot), keeps?: [keepsake ids] (taken by the last landing), owed?: [awards a full device
//               refused, tried again on the next write chance], fp?: heroFp of the real hero as saved at the door
//               (descentfix1: the run resumes only for that hero) }
//     A run record is never written over the hero slot, and the hero slot is never written from it. The run hero is a
//     separate entity built from this record (landing 1: a fresh level 1 hero of the class; landing 5: `hero`).
//   - One setItem per change (the whole blob), so a tab that dies between writes leaves the last whole record. A torn or
//     unreadable blob is copied to `<key>.bad` once and read as no runs: the run is cleanly ended, the hero untouched.
//   - Only landings are written (floor 1's start when the run begins, the floor 5 and floor 10 landings when reached): a
//     reload mid-floor returns to the last landing, as the brief asks.

export const RUN_KEY = 'lexicon_realms.descent';
export const RUN_VERSION = 1;
export const LANDINGS = Object.freeze([1, 5, 10]);
export const CARRY_MAX = 2;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const hidOf = (c) => `${c.id | 0}:${String(c.name || '').toLowerCase()}`;
/** descentfix1: which stored hero a run started from. The slot is locked and byte-identical through a live run (the drop
 *  writer adds only state.deep, Deepfound pieces waiting and the depth title, none of these), so a hero with another level,
 *  XP or save stamp in the same slot is another hero: a delete and a new hero, or a backup restored over it after a
 *  reload. A run record (field `fp`) resumes only for the hero whose fingerprint it holds. */
export function heroFp(c) {
  if (!c || typeof c !== 'object') return null;
  const s = c.state && typeof c.state === 'object' ? c.state : {};
  return `${hidOf(c)}|${c.cls}|${s.level | 0}|${s.xp | 0}|${Number.isFinite(s.savedAt) ? s.savedAt : 0}`;
}
/** descentfix1: a live run stored for hero `c` (read from storage, not memory: right after a reload nothing is locked yet),
 *  that is still that hero's (its fingerprint matches, or the record has none). Read only: never writes. */
export function storedLiveRun(storage, c) {
  return liveIn(readRuns(storage), c);
}
/** descentfix2: the ids of the heroes in `chars` with a stored live run (storedLiveRun), the record read once. */
export function liveRunIds(storage, chars) {
  const o = readRuns(storage), out = new Set();
  if (!o) return out;
  for (const c of Array.isArray(chars) ? chars : []) if (liveIn(o, c)) out.add(c.id);
  return out;
}
/** The stored run record as loadRuns would accept it, or null (read only). */
function readRuns(storage) {
  if (!storage) return null;
  try { const o = JSON.parse(storage.getItem(RUN_KEY) || 'null'); return isObj(o) && o.v === RUN_VERSION && isObj(o.runs) && isObj(o.best) ? o : null; } catch { return null; }
}
// descentfix2: a record the flow would drop on load (validRun, the key) is no run: it holds no hero back
function liveIn(o, c) {
  if (!o || !isObj(c)) return null;
  const k = hidOf(c), r = o.runs[k];
  if (!isObj(r) || r.phase !== 'live' || r.hid !== k || !validRun(r) || (r.charId != null && r.charId !== c.id)) return null;
  return r.fp == null || r.fp === heroFp(c) ? r : null;
}

/** A run record that can be resumed. The landing hero (when there is one) must be a hero save of the run's class. */
export function validRun(r) {
  if (!isObj(r) || r.v !== RUN_VERSION || typeof r.hid !== 'string' || !Number.isInteger(r.seed) || r.seed < 0 || r.seed > 0xffffffff) return false;
  if (!LANDINGS.includes(r.landing) || !['live', 'paused'].includes(r.phase) || typeof r.cls !== 'string' || typeof r.name !== 'string') return false;
  if (r.rid != null && typeof r.rid !== 'string') return false;
  if (r.fp != null && typeof r.fp !== 'string') return false;
  if (r.carry != null && !(Array.isArray(r.carry) && r.carry.length <= CARRY_MAX && r.carry.every((x) => isObj(x) && typeof x.item === 'string' && isObj(x.inst) && isObj(x.inst.deep)))) return false;
  if (r.keeps != null && !(Array.isArray(r.keeps) && r.keeps.length <= 20 && r.keeps.every((x) => typeof x === 'string'))) return false;
  if (r.owed != null && !(Array.isArray(r.owed) && r.owed.length <= 4 && r.owed.every((x) => isObj(x) && typeof x.id === 'string'))) return false;
  if (r.landing === 1) return r.hero == null;
  const h = r.hero;
  return isObj(h) && h.cls === r.cls && Number.isInteger(h.level) && h.level >= 1 && isObj(h.equip);
}

export function loadRuns(storage) {
  const empty = () => ({ v: RUN_VERSION, runs: {}, best: {} });
  let raw = null;
  try { raw = storage ? storage.getItem(RUN_KEY) : null; } catch { raw = null; }
  if (raw == null) return { data: empty(), bad: false };
  let o = null;
  try { o = JSON.parse(raw); } catch { o = null; }
  if (!isObj(o) || o.v !== RUN_VERSION || !isObj(o.runs) || !isObj(o.best)) {
    try { if (storage.getItem(RUN_KEY + '.bad') == null) storage.setItem(RUN_KEY + '.bad', String(raw)); } catch { /* full or blocked */ }
    return { data: empty(), bad: true };
  }
  // a run that cannot be resumed is dropped (cleanly ended); its best floor is kept
  const runs = {};
  let dropped = 0;
  for (const [k, r] of Object.entries(o.runs)) { if (validRun(r) && r.hid === k) runs[k] = r; else dropped++; }
  return { data: { v: RUN_VERSION, runs, best: o.best }, bad: false, dropped };
}

export function createRunStore(storage) {
  let { data, bad } = loadRuns(storage);
  const write = () => { try { if (!storage) return false; storage.setItem(RUN_KEY, JSON.stringify(data)); return true; } catch { return false; } };
  return {
    get bad() { return bad; },
    get data() { return data; },
    reload() { ({ data, bad } = loadRuns(storage)); return data; },
    get(hid) { const r = data.runs[hid]; return r ? JSON.parse(JSON.stringify(r)) : null; },
    best(hid) { return data.best[hid] ? { ...data.best[hid] } : null; },
    /** Write one run (a fresh start, a landing, a pause). false when storage refused: the caller must not go on as if saved. */
    put(run) {
      if (!validRun(run)) return false;
      const before = data.runs[run.hid];
      data.runs[run.hid] = JSON.parse(JSON.stringify(run));
      if (write()) return true;
      if (before) data.runs[run.hid] = before; else delete data.runs[run.hid];
      return false;
    },
    /** End a run: it goes, its deepest floor may be the hero's best. Returns { deepest, best, newBest, cls }. */
    end(hid, { deepest = 0, cls = null } = {}) {
      const r = data.runs[hid];
      delete data.runs[hid];
      const was = data.best[hid] ? data.best[hid].floor | 0 : 0;
      const d = Math.max(deepest | 0, r ? r.deepest | 0 : 0);
      const newBest = d > was;
      if (newBest) data.best[hid] = { floor: d, cls: cls || (r && r.cls) || null };
      write();
      return { deepest: d, best: Math.max(was, d), newBest, cls: cls || (r && r.cls) || null };
    },
    /** Drop a run that cannot go on (a bad record): no best floor is set. */
    drop(hid) { if (!data.runs[hid]) return false; delete data.runs[hid]; return write(); },
  };
}
