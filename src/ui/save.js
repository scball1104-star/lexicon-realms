// Local characters and options (localStorage, versioned). Pure apart from the storage object passed in, so Node tests
// run it with a fake storage.
//
//   const store = createCharStore(window.localStorage)
//   store.list()  store.add({ name, cls, look })  store.remove(id)  store.update(id, patch)  store.get(id)
//   validateName('scott', store.list()) -> { ok: true, name: 'Scott' } | { ok: false, reason }
//
// Schema v2 (key `lexicon_realms.chars`; Builds 2, docs/design/BUILDS_2.md section 8):
//   { v: 2, nextId: 3, seq: 9, chars: [{ id, name, cls, look, level, xp, zone, zoneName, x, y, createdSeq, lastPlayedSeq,
//     state?, hinted?, tips?, build?, migratedFrom? }] }
//   tips: the onboarding hints this hero has done (wave 7, src/ui/onboard.js); missing on a hero from before them
//   state: the full character (CONTRACTS 2.4 addPlayer restore) with `v: 2` and `build` (src/data/builds2.js newBuild:
//   talent ranks, undo, skill picks, signatures, leaning, auto-spend, respec counter, free respec flag).
//   build at the top level: only for a v1 hero that never entered the world (no state yet); entering moves it into state.
// `x, y` are tiles (null = the class start spot). Seqs are counters, not wall-clock times.
//
// v1 -> v2 (migrateV1): every hero keeps name, class, look, level, XP, gold, gear, bags, quests and position; a build is
// added with a one-time free respec flagged (`freeRespecWhy: 'builds2'`), because today's talents are retired by Builds 2.
// The v1 blob is copied to `<key>.v1` the first time it is migrated, so a rollback can always get it back.
// A corrupt, unknown or newer-version blob is never overwritten: it is copied to `<key>.bad` and the list starts empty.
import { buildFromV1 } from '../data/builds2.js';
import { clampApp } from '../data/appearance.js';   // wave 6: a new hero's own look (optional `app`; none = today's look)
import { cleanTitles, TITLES } from '../data/titles.js';   // cap 50: titles are account-wide (mirrorTitles below)
import { storedLiveRun, liveRunIds } from '../descent/run_store.js';   // descentfix1: a hero away in the Long Descent, read from storage

export const CHAR_KEY = 'lexicon_realms.chars';
export const OPTIONS_KEY = 'lexicon_realms.options';
export const SAVE_VERSION = 2;
export const STATE_VERSION = 2;                  // the per-hero `state` blob (main.js saveState)
export const MAX_CHARS = 6;
export const NAME_MIN = 2, NAME_MAX = 12;
export const CLASS_IDS = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];
export const LOOKS = 3;
export const BAR_SLOTS = 8;                      // the skill bar (was 6): a save carries 8 slots, an empty slot is null

/** A bar as saved: exactly BAR_SLOTS entries (ability id, `item:<itemId>` for an item on the bar, or null). An old 6-slot
 *  bar pads with empty slots. */
export function padBar(bar) {
  const ids = Array.isArray(bar) ? bar.slice(0, BAR_SLOTS).map((id) => (typeof id === 'string' && id ? id : null)) : [];
  while (ids.length < BAR_SLOTS) ids.push(null);
  return ids;
}
const barOk = (bar) => Array.isArray(bar) && bar.length === BAR_SLOTS;
/** A hero's state with its bar at 8 slots (unchanged when it already is). */
const withBar = (s) => (isObj(s) && Array.isArray(s.bar) && !barOk(s.bar) ? { ...s, bar: padBar(s.bar) } : s);

/** Player names: letters only, 2 to 12, shown as Capitalised. Unique per PC (case-insensitive). */
export function validateName(raw, existing = []) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { ok: false, reason: 'Enter a name.' };
  if (!/^[A-Za-z]+$/.test(s)) return { ok: false, reason: 'Letters only, no spaces or numbers.' };
  if (s.length < NAME_MIN) return { ok: false, reason: `At least ${NAME_MIN} letters.` };
  if (s.length > NAME_MAX) return { ok: false, reason: `At most ${NAME_MAX} letters.` };
  const name = s[0].toUpperCase() + s.slice(1).toLowerCase();
  if (existing.some((c) => c.name.toLowerCase() === name.toLowerCase())) return { ok: false, reason: 'You already have a hero with that name.' };
  return { ok: true, name };
}

function blank() { return { v: SAVE_VERSION, nextId: 1, seq: 0, chars: [] }; }

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const validChar = (c) => isObj(c) && typeof c.name === 'string' && CLASS_IDS.includes(c.cls);

/** One v1 hero in the v2 shape. Nothing the hero earned is dropped: every field of the old state is kept. */
export function migrateCharV1(c) {
  const out = { id: c.id | 0, name: c.name, cls: c.cls, look: Math.max(0, Math.min(LOOKS - 1, c.look | 0)), level: Math.max(1, c.level | 0 || 1),
    xp: c.xp | 0, zone: c.zone || null, zoneName: c.zoneName || null, x: c.x ?? null, y: c.y ?? null, createdSeq: c.createdSeq | 0, lastPlayedSeq: c.lastPlayedSeq | 0,
    ...(c.hinted ? { hinted: true } : {}), migratedFrom: 1 };
  const s = isObj(c.state) ? c.state : null;
  if (s) {
    const level = Math.max(1, (s.level | 0) || out.level);
    const build = buildFromV1({ cls: c.cls, level, xp: s.xp | 0, known: Array.isArray(s.known) ? s.known : [], talents: isObj(s.talents) ? s.talents : {},
      questsDone: Array.isArray(s.questsDone) ? s.questsDone : [] });
    out.state = { ...s, v: STATE_VERSION, build, ...(Array.isArray(s.bar) ? { bar: padBar(s.bar) } : {}) };
  } else {
    out.build = buildFromV1({ cls: c.cls, level: out.level, xp: out.xp });
  }
  return out;
}

/** Bring any stored blob to the current schema, or report why not. `migrated` names the version it came from. */
export function migrate(raw) {
  if (raw == null) return { data: blank(), bad: false };
  let o;
  try { o = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return { data: blank(), bad: true }; }
  if (!isObj(o) || !Array.isArray(o.chars)) return { data: blank(), bad: true };
  if (o.v === 1) {
    const chars = o.chars.filter(validChar).slice(0, MAX_CHARS).map(migrateCharV1);
    const nextId = Math.max(o.nextId | 0, 1 + Math.max(0, ...chars.map((c) => c.id)));
    return { data: { v: SAVE_VERSION, nextId, seq: o.seq | 0, chars }, bad: false, migrated: 1 };
  }
  if (o.v !== SAVE_VERSION) return { data: blank(), bad: true };       // newer or unknown: keep it aside, never clobber
  // already v2: loaded as stored (a valid blob comes back unchanged); only entries that cannot be a hero are dropped
  // a bar saved before the bar grew to 8 slots pads with empty slots (the hero's skills fill them when it loads)
  const chars = o.chars.filter(validChar).slice(0, MAX_CHARS).map((c) => (c.state && withBar(c.state) !== c.state ? { ...c, state: withBar(c.state) } : c));
  if (chars.length === o.chars.length && chars.every((c, i) => c === o.chars[i]) && Number.isInteger(o.nextId) && o.nextId > Math.max(0, ...chars.map((c) => c.id | 0))) return { data: o, bad: false };
  const nextId = Math.max(o.nextId | 0, 1 + Math.max(0, ...chars.map((c) => c.id | 0)));
  return { data: { ...o, nextId, chars }, bad: false };
}

// ---------------------------------------------------------------- titles (cap 50, account-wide)
// A title earned on one hero is offered to every hero in the same store (BRIEF_cap50_far_margin.md section 6.3). The sim
// keeps each hero's owned list in its state (`titles`, additive: SAVE_VERSION is unchanged); the store mirrors the union
// into every hero that has a state whenever a hero's state is saved or imported. The title a hero SHOWS (`title`) stays
// its own. The cloud roster saves each hero's state as it is, so the mirrored list rides along.

/** Every title any hero in this list owns, once each, in the data's order. */
export function accountTitles(chars) {
  const all = [];
  for (const c of Array.isArray(chars) ? chars : []) if (isObj(c) && isObj(c.state) && Array.isArray(c.state.titles)) all.push(...c.state.titles);
  return cleanTitles(all).filter((id) => !TITLES[id].hero);   // BACKLOG 219: a depth title (`hero: true`) stays with its own hero
}
/** Give every hero with a state the account's titles (in place). Returns how many heroes changed. `skip`: hero ids left
 *  as they are (BACKLOG 219: a hero put away for a Long Descent run is never rewritten). */
export function mirrorTitles(data, skip = null) {
  const all = accountTitles(data && data.chars);
  if (!all.length) return 0;
  let n = 0;
  for (const c of data.chars) {
    if (!isObj(c) || !isObj(c.state)) continue;
    if (skip && skip.has(c.id)) continue;
    const own = Array.isArray(c.state.titles) ? c.state.titles : [];
    if (all.every((id) => own.includes(id))) continue;
    c.state = { ...c.state, titles: cleanTitles([...own, ...all]) };
    n++;
  }
  return n;
}

// BACKLOG 219 (the Long Descent): a hero put away for a run is LOCKED. While locked, no write may change what the hero is:
// update() refuses any patch with a hero field (HERO_FIELDS), remove() and importChar({ as: 'replace' }) refuse, and the
// account's titles are not mirrored into it. Small bookkeeping (the last played order, tips, the quest arrow) still saves.
// The run hero is a different entity; the store never sees it. writeLocked() is the ONLY way to change a locked hero, and
// only with the lock's own token: it is reserved for the Deepfound drop writer (src/descent/drop_writer.js, row 219 piece 1
// slice 2). Locks live in memory: a reload starts unlocked, and the flow locks again when it puts the run hero back.
// descentfix1: remove() and importChar({ as: 'replace' }) also read the stored run record (src/descent/run_store.js
// storedLiveRun), so right after a reload, before the run hero is back and the lock is taken again, they still refuse.
// descentfix2: so does every update() with a hero field, and the account's titles skip such a hero too (awayIds): a hero
// with a stored live run is away, locked or not. (The flow sees to it that a hero played at home has no live run stored:
// flow.js park, so this never holds back a hero's own play.)
// A locked write is guarded by a write-ahead copy (WAL_KEY): the hero list as it was is put aside first, then the new
// list is written, then the copy goes. A load that finds the copy keeps the list if it reads whole, and puts the copy back
// if the list was torn: so a tab that dies anywhere in a locked write leaves the old list or the new one, never a broken one.
export const WAL_KEY = CHAR_KEY + '.wal';
/** Settle a locked write a tab died inside (createCharStore calls it before it reads). Returns 'none' | 'kept' | 'restored'. */
export function settleWal(storage) {
  let wal = null, raw = null;
  try { wal = storage ? storage.getItem(WAL_KEY) : null; } catch { wal = null; }
  if (wal == null) return 'none';
  try { raw = storage.getItem(CHAR_KEY); } catch { raw = null; }
  const whole = (txt) => { if (txt == null) return false; try { const o = JSON.parse(txt); return isObj(o) && Array.isArray(o.chars); } catch { return false; } };
  let out = 'kept';
  if (!whole(raw) && whole(wal)) {
    try { if (raw != null) storage.setItem(CHAR_KEY + '.bad', String(raw)); } catch { /* full or blocked */ }
    try { storage.setItem(CHAR_KEY, wal); out = 'restored'; } catch { return 'none'; }   // try again on the next load
  }
  try { storage.removeItem(WAL_KEY); } catch { /* the next load settles it again: the list is whole now */ }
  return out;
}
export const HERO_FIELDS = Object.freeze(['state', 'level', 'xp', 'zone', 'zoneName', 'x', 'y', 'build', 'cls', 'name']);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function createCharStore(storage) {
  const locks = new Map();                       // hero id -> the lock's token (BACKLOG 219)
  const read = () => {
    settleWal(storage);                          // BACKLOG 219: a locked write a tab died inside (WAL_KEY above)
    let raw = null;
    try { raw = storage ? storage.getItem(CHAR_KEY) : null; } catch { raw = null; }
    const { data, bad, migrated } = migrate(raw);
    if (bad && raw != null) { try { storage.setItem(CHAR_KEY + '.bad', String(raw)); } catch { /* full or blocked */ } }
    // keep the old blob once, then write the new one so the next load is a plain v2 load
    if (migrated && raw != null) {
      try { if (storage.getItem(CHAR_KEY + '.v1') == null) storage.setItem(CHAR_KEY + '.v1', String(raw)); } catch { /* full or blocked */ }
      // every hero as it was before the format changed, in the automatic backups (Restore hero lists them by date)
      try { const old = JSON.parse(String(raw)); for (const c of (old && Array.isArray(old.chars) ? old.chars : []).filter(validChar)) takeSnap(storage, c, 'update', { sv: old.v | 0 }); } catch { /* unreadable: the .v1 copy still has it */ }
      try { storage.setItem(CHAR_KEY, JSON.stringify(data)); } catch { /* the migrated list still loads from memory */ }
    }
    return data;
  };
  let data = read();
  let lockSeq = 0;
  // descentfix1: away = locked in memory, or a live Descent run stored for this very hero (a reload starts with no locks, and
  // the Heroes screen comes before the run is put back: a delete or a restore over the hero then would leave the run to
  // resume against another hero). A stored run whose hero has since changed (its fingerprint) holds nothing back.
  const away = (id) => locks.has(id) || !!storedLiveRun(storage, data.chars.find((c) => c.id === id));
  const awayIds = () => { const s = liveRunIds(storage, data.chars); for (const id of locks.keys()) s.add(id); return s; };   // descentfix2
  const write = () => { try { if (storage) storage.setItem(CHAR_KEY, JSON.stringify(data)); return true; } catch { return false; } };
  return {
    get data() { return data; },
    reload() { data = read(); return data; },
    /** Most recently played first. */
    list() { return [...data.chars].sort((a, b) => b.lastPlayedSeq - a.lastPlayedSeq || a.id - b.id); },
    get(id) { return data.chars.find((c) => c.id === id) || null; },
    full() { return data.chars.length >= MAX_CHARS; },
    add({ name, cls, look, start = null, app = null }) {
      if (data.chars.length >= MAX_CHARS) return { ok: false, reason: `You can keep ${MAX_CHARS} heroes on this PC.` };
      const v = validateName(name, data.chars);
      if (!v.ok) return v;
      if (!CLASS_IDS.includes(cls)) return { ok: false, reason: 'Pick a class.' };
      const c = { id: data.nextId++, name: v.name, cls, look: Math.max(0, Math.min(LOOKS - 1, look | 0)), level: 1, xp: 0,
        zone: null, x: null, y: null, createdSeq: ++data.seq, lastPlayedSeq: data.seq,
        ...(start === 'realm' || start === 'willowmere' ? { start } : {}),     // big world: the class's start realm or Willowmere (optional)
        ...(clampApp(app) ? { app: clampApp(app) } : {}) };                    // wave 6: the hero's own look (optional; the save version is unchanged)
      data.chars.push(c);
      write();
      return { ok: true, char: c };
    },
    remove(id) { if (away(id)) return false; const n = data.chars.length; data.chars = data.chars.filter((c) => c.id !== id); write(); return data.chars.length < n; },
    update(id, patch) {
      const c = data.chars.find((o) => o.id === id); if (!c) return null;
      if (isObj(patch) && HERO_FIELDS.some((k) => own(patch, k)) && away(id)) return null;   // BACKLOG 219: put away for a run (descentfix2: or stored live)
      Object.assign(c, patch); if (patch && isObj(patch.state)) mirrorTitles(data, awayIds()); write(); return c;
    },   // cap 50: titles mirror on a save
    /** BACKLOG 219: lock hero `id` for a Long Descent run; returns the token unlock() and writeLocked() need. */
    lock(id) { if (!data.chars.some((o) => o.id === id)) return null; const t = { id, at: ++lockSeq }; locks.set(id, t); return t; },
    unlock(id, token) { if (locks.get(id) === token) locks.delete(id); return !locks.has(id); },
    locked(id) { return locks.has(id); },
    /** The ONLY write to a locked hero (row 219 piece 1 slice 2, the Deepfound drop writer): mutate(c) changes the stored
     *  hero in place, once, and it is written at once. false without the lock's token or when storage refused. */
    writeLocked(id, token, mutate) {
      if (!token || locks.get(id) !== token || typeof mutate !== 'function') return false;
      const c = data.chars.find((o) => o.id === id);
      if (!c) return false;
      const before = JSON.stringify(c);
      // 1. the list as it is, put aside; 2. the list with the change; 3. the copy goes (settleWal: a tab that dies between)
      let old = null;
      try { old = storage ? storage.getItem(CHAR_KEY) : null; } catch { old = null; }
      const undo = () => { const o = JSON.parse(before); for (const k of Object.keys(c)) delete c[k]; Object.assign(c, o); };
      if (old != null) { try { storage.setItem(WAL_KEY, old); } catch { return false; } }
      mutate(c);
      if (!write()) { undo(); try { storage.removeItem(WAL_KEY); } catch { /* settled on the next load */ } return false; }   // nothing half done stays in memory
      try { storage.removeItem(WAL_KEY); } catch { /* settled on the next load */ }
      return true;
    },
    touch(id) { return this.update(id, { lastPlayedSeq: ++data.seq }); },
    /** Bring a hero from a backup (src/ui/backup.js decodeHero gives a v2 hero). Never overwrites unasked:
     *  { as: 'new', name? } adds it with a new id on this device (name defaults to the hero's own; it must be free);
     *  { as: 'replace', id } puts it in place of hero `id` (same id; the caller snapshots the old one first). */
    importChar(hero, { as = 'new', id = null, name = null } = {}) {
      if (!validChar(hero)) return { ok: false, reason: 'That is not a hero.' };
      const c = JSON.parse(JSON.stringify(hero));
      if (as === 'replace') {
        if (away(id)) return { ok: false, reason: 'That hero is away in the Long Descent.' };   // BACKLOG 219 (descentfix1: also right after a reload)
        const old = data.chars.find((o) => o.id === id);
        if (!old) return { ok: false, reason: 'That hero is not on this device.' };
        const v = validateName(name || c.name, data.chars.filter((o) => o.id !== id));
        if (!v.ok) return v;
        Object.assign(c, { id, name: v.name, createdSeq: old.createdSeq, lastPlayedSeq: ++data.seq });
        if (isObj(c.state)) c.state.name = v.name;
        data.chars[data.chars.indexOf(old)] = c;
        mirrorTitles(data, awayIds());   // cap 50: a restored hero's titles join the account (and it gets the account's)
        write();
        return { ok: true, char: c };
      }
      if (data.chars.length >= MAX_CHARS) return { ok: false, reason: `You can keep ${MAX_CHARS} heroes on this device. Delete one or replace one.` };
      const v = validateName(name || c.name, data.chars);
      if (!v.ok) return v;
      Object.assign(c, { id: data.nextId++, name: v.name, createdSeq: ++data.seq, lastPlayedSeq: data.seq });
      if (isObj(c.state)) c.state.name = v.name;
      data.chars.push(c);
      mirrorTitles(data, awayIds());   // cap 50: a restored hero's titles join the account (and it gets the account's)
      write();
      return { ok: true, char: c };
    },
  };
}

// ---------------------------------------------------------------- automatic backups (snapshots)
// The last SNAP_KEEP copies of each hero, under their own key so a broken hero list never takes them with it: one before
// any save-format change (createCharStore read) and one a day of play (ui.js enter and save). A deleted hero's copies are
// kept too (Restore hero lists them). Schema v1: { v: 1, list: [{ hid, id, name, cls, level, at, day, why, sv, char }] }
// (why: 'update' | 'daily' | 'replace'; sv: the save version the copy is in, 1 or 2; char: the stored hero as it was).
// A full storage drops the oldest copies of other heroes first; a backup never stops the real save.
export const SNAP_KEY = 'lexicon_realms.snaps';
export const SNAP_KEEP = 3;
const SNAP_MAX = 24;                              // every copy on the device, all heroes together

/** A local calendar day, 'YYYY-MM-DD' (the player's own clock: "once a day of play"). */
export function dayOf(ms) { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const hidOf = (c) => `${c.id | 0}:${String(c.name || '').toLowerCase()}`;

export function loadSnaps(storage) {
  let o = null;
  try { o = JSON.parse((storage && storage.getItem(SNAP_KEY)) || 'null'); } catch { o = null; }
  return isObj(o) && o.v === 1 && Array.isArray(o.list) ? o.list.filter((s) => isObj(s) && validChar(s.char)) : [];
}
function writeSnaps(storage, list) {
  const all = [...list];
  while (all.length) {
    try { storage.setItem(SNAP_KEY, JSON.stringify({ v: 1, list: all })); return true; } catch { /* full: drop the oldest copy and try again */ }
    if (all.length === 1) break;
    let oldest = 0;
    for (let i = 1; i < all.length - 1; i++) if (all[i].at < all[oldest].at) oldest = i;   // never the copy just taken (last)
    all.splice(oldest, 1);
  }
  return false;
}
/** Keep a copy of hero `c` now. false when storage refused it (the hero itself is untouched either way). */
export function takeSnap(storage, c, why = 'daily', { sv = SAVE_VERSION, now = Date.now() } = {}) {
  if (!storage || !validChar(c)) return false;
  const hid = hidOf(c);
  let list = loadSnaps(storage);
  const entry = { hid, id: c.id | 0, name: c.name, cls: c.cls, level: (isObj(c.state) && c.state.level) || c.level || 1, at: now, day: dayOf(now), why, sv: sv || SAVE_VERSION, char: JSON.parse(JSON.stringify(c)) };
  const mine = list.filter((s) => s.hid === hid).sort((a, b) => a.at - b.at);
  const drop = new Set(mine.slice(0, Math.max(0, mine.length - (SNAP_KEEP - 1))));
  list = list.filter((s) => !drop.has(s));
  while (list.length >= SNAP_MAX) { let o = 0; for (let i = 1; i < list.length; i++) if (list[i].at < list[o].at) o = i; list.splice(o, 1); }
  list.push(entry);
  return writeSnaps(storage, list);
}
const snapDays = new WeakMap();                     // storage -> (hid -> the day already copied): saves re-reading the list every save
/** Once a day of play: a copy of the hero unless one was taken today. A hero not yet in the world has nothing to keep. */
export function snapDaily(storage, c, now = Date.now()) {
  if (!storage || !validChar(c) || !isObj(c.state)) return false;
  const hid = hidOf(c), day = dayOf(now);
  let seen = null;
  try { seen = snapDays.get(storage); if (!seen) { seen = new Map(); snapDays.set(storage, seen); } } catch { seen = new Map(); }
  if (seen.get(hid) === day) return false;
  seen.set(hid, day);
  if (loadSnaps(storage).some((s) => s.hid === hid && s.day === day && s.why === 'daily')) return false;
  return takeSnap(storage, c, 'daily', { now });
}

// ---------------------------------------------------------------- the Shared chest tab
// Every hero on this device sees one Shared tab of the Lantern Chest (src/sim/storage.js). It lives OUTSIDE the hero list,
// under its own key with its own version, so deleting a hero never deletes shared items and two heroes never write a
// stale copy over each other. NEVER fold it into CHAR_KEY or bump SAVE_VERSION for it: load() treats any other `v` as
// unknown and the hero list comes up empty. Schema v1: { v: 1, rows, items: [{ item, qty, inst? }], glyphs: [{ item, qty }] }.
// A corrupt or newer blob is copied to `<key>.bad` once and the tab starts empty (never overwritten unseen).
export const SHARED_KEY = 'lexicon_realms.shared';
export const SHARED_VERSION = 1;

/** The Shared tab from storage: { rows, items, glyphs } (empty when there is none). */
export function loadShared(storage) {
  const empty = { rows: 0, items: [], glyphs: [] };
  let raw = null;
  try { raw = storage ? storage.getItem(SHARED_KEY) : null; } catch { raw = null; }
  if (raw == null) return empty;
  let o = null;
  try { o = JSON.parse(raw); } catch { o = null; }
  if (!isObj(o) || o.v !== SHARED_VERSION) {
    try { if (storage.getItem(SHARED_KEY + '.bad') == null) storage.setItem(SHARED_KEY + '.bad', String(raw)); } catch { /* full or blocked */ }
    return { ...empty, bad: true };
  }
  return { rows: Math.max(0, o.rows | 0), items: Array.isArray(o.items) ? o.items : [], glyphs: Array.isArray(o.glyphs) ? o.glyphs : [] };
}
/** Write the Shared tab (main.js calls it on every chest event that touched it). False when storage refused. */
export function saveShared(storage, tab) {
  if (!storage || !tab) return false;
  try { storage.setItem(SHARED_KEY, JSON.stringify({ v: SHARED_VERSION, rows: tab.rows | 0, items: tab.items || [], glyphs: tab.glyphs || [] })); return true; } catch { return false; }
}

// ---------------------------------------------------------------- options

export const DEFAULT_OPTIONS = Object.freeze({
  v: 1, music: 0.7, sfx: 0.8, zoom: 1, fx: 'high',
  shake: true,               // the 3D effects' small camera kick on your own big hits (fx kit, 2026-11-23) and, since wave 6, the hit stop
  cam: 'fixed',              // 3D camera: 'fixed' (today's north-up, the default) or 'horizon' (wave 5b, an option)
  synth: true,               // synth music for places with no track of their own and live synth sounds (wave 5b, 2026-11-24)
  questScenes: true,         // quest scenes (wave 6, 3D): talk camera, paced text, murmur, flourishes; false = today's npc window
  r3d: false,                // the 3D preview renderer (Scott 2026-11-19: a switch in Settings instead of the ?r=3d link)
  hudStyle: 'tome',          // hudgrand: the in-game HUD, 'tome' (Grand tome, smooth and full resolution, the default) or 'classic' (the pixel HUD)
  skin: 'lantern',           // window style (wave 6 uiskin): 'lantern' (Lantern and Vellum, the default) or 'classic' (one wave)
  text: 'auto',              // text size: 'auto' (Large on a phone, Normal on PC), 'normal' or 'large' once picked in Settings
  binds: {},                 // action -> KeyboardEvent.code overrides (see keymap.js ACTIONS for defaults)
  hints: true,               // wave 7 onboarding: by-doing hints for a new hero (the switch is in Help, src/ui/onboard.js)
  chat: true,                // the chat and log panel, bottom left (backlog 177): false = hidden (its button and key bring it back)
  quality3d: 'auto',         // 3D Quality (speed lane, 2026-11-28): 'auto' steps the work to the GPU; 'high', 'medium', 'low' fix it
  hudLayout: null,           // hudmove: the HUD pieces the player moved or resized, for PC and phone (src/ui/hud_move.js); null = as designed
  miniZoom: 1,               // minizoom (row 230): the minimap's zoom stop, 0.5 to 2 of today's scale (src/ui/minizoom.js cleanZoom); 1 = as before
  fps: false,                // a small frame-rate readout at the top of the 3D view
  cloud: true,               // cloud_live: Cloud saves (a copy of each hero on the game's server; ?cloud=0 turns the cloud off)
});

export function loadOptions(storage) {
  let o = null;
  try { o = JSON.parse(storage.getItem(OPTIONS_KEY) || 'null'); } catch { o = null; }
  if (!o || o.v !== 1) return JSON.parse(JSON.stringify(DEFAULT_OPTIONS));
  return { ...JSON.parse(JSON.stringify(DEFAULT_OPTIONS)), ...o, binds: { ...(o.binds || {}) } };
}
export function saveOptions(storage, o) { try { storage.setItem(OPTIONS_KEY, JSON.stringify(o)); return true; } catch { return false; } }
