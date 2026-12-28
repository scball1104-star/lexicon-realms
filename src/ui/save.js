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

// ---------------------------------------------------------------- heroes lane (BACKLOG 239, part 1): heroes going back
// Three guards, none of which changes the save format (SAVE_VERSION is unchanged; `ws` is an optional hero field):
// 1. Two tabs. The store used to read the list once, at page load, and write that whole list on every save (every 5 s).
//    A second tab of the game (an invite link opened in a new tab, a tab left open, an installed app and a browser tab on
//    Android) then wrote its old copy of the list over the other tab's: heroes made there went missing and heroes played
//    there went back to where the old tab last saw them. Now every write first reads the list as stored (sync) and takes
//    it when another tab changed it, and a hero carries the stamp of the tab that last entered it (`ws`, given by touch,
//    which the game calls on entering the world). A tab whose stamp is no longer the stored one does not save that hero
//    over the newer one: update() returns null and opts.onConflict(id, hero) is called once. The newest tab to enter wins.
//    A stale tab takes the hero back (verify fix, Medium 1) once the other tab has let go of it: it closed or left the
//    world (release() takes its stamp off), or it has not played the hero for STALE_QUIET_MS (the hero's played time and
//    stamp stand still: the tab is in the background, or closed without saying so). It takes it back only when the stored
//    hero holds no play this tab lacks (progressOf is what this tab last saved or entered with), so a newer save is never
//    written over; opts.onResume(id, hero) says so. Until then the stale tab saves nothing of that hero.
// 2. A write the browser refused (storage full or blocked) is no longer silent: opts.onWriteFail() is called.
// 3. The last good copy (LAST_KEY, keepLast): the list as last kept whole, under its own key. A list that is missing or
//    cannot be read at load comes back from it (store.restored says so). A list from a newer game version is never
//    replaced (it is a newer save, not a broken one).
export const LAST_KEY = CHAR_KEY + '.last';
export const STALE_QUIET_MS = 20000;            // the other tab has not played the hero this long: it has let go of it
// what a save carries that is not play: the time it was written, where the hero stands, health and power, cooldowns,
// buffs, the rest XP banked by the clock, a lamp's hold that counts down by the second (src/sim/lamps.js, found in the
// browser: a tab that only stood in Lampfall changed it), and this lane's bookkeeping
const LOOSE = new Set(['savedAt', 'zone', 'tx', 'ty', 'hp', 'res', 'cdLeft', 'auras', 'rest', 'lamps', 'played', 'ws', 'lastPlayedSeq']);
/** A hero's play as a string: two copies with the same progressOf hold the same play (see LOOSE for what is left out). */
export function progressOf(c) {
  if (!isObj(c)) return '';
  const st = isObj(c.state) ? Object.fromEntries(Object.entries(c.state).filter(([k]) => !LOOSE.has(k))) : null;
  return JSON.stringify([c.name, c.cls, c.level | 0, c.xp | 0, st]);
}
/** The last good copy, in today's shape, or null. */
export function loadLast(storage) {
  let o = null;
  try { o = JSON.parse((storage && storage.getItem(LAST_KEY)) || 'null'); } catch { o = null; }
  if (!isObj(o) || o.v !== 1 || !isObj(o.list)) return null;
  const m = migrate(o.list);
  return m.bad ? null : { data: m.data, at: Number(o.at) || 0 };
}
/** Keep `data` (a hero list, CHAR_KEY schema) as the last good copy. false when storage refused it. */
export function keepLast(storage, data, now = Date.now()) {
  if (!storage || !isObj(data) || !Array.isArray(data.chars) || !data.chars.every(validChar)) return false;
  try { storage.setItem(LAST_KEY, JSON.stringify({ v: 1, at: now, list: data })); return true; } catch { return false; }
}
/** A stored blob that reads as a whole list of an unknown or newer version (never replaced by the last good copy). */
const newerList = (raw) => { try { const o = JSON.parse(raw); return isObj(o) && Array.isArray(o.chars) && o.v !== 1 && o.v !== SAVE_VERSION; } catch { return false; } };

export function createCharStore(storage, { onConflict = null, onWriteFail = null, onResume = null, now = () => Date.now(), quietMs = STALE_QUIET_MS } = {}) {
  const locks = new Map();                       // hero id -> the lock's token (BACKLOG 219)
  let lastRaw = null;                            // heroes lane: the list as this tab last read or wrote it
  let restored = null;                           // heroes lane: { n, why, at } when the load came from the last good copy
  const read = () => {
    settleWal(storage);                          // BACKLOG 219: a locked write a tab died inside (WAL_KEY above)
    let raw = null;
    try { raw = storage ? storage.getItem(CHAR_KEY) : null; } catch { raw = null; }
    const { data, bad, migrated } = migrate(raw);
    lastRaw = raw;
    restored = null;
    if (bad && raw != null) { try { storage.setItem(CHAR_KEY + '.bad', String(raw)); } catch { /* full or blocked */ } }
    // heroes lane: a list that is missing or unreadable comes back from the last good copy (a newer version's list stays)
    if (raw == null || (bad && !newerList(raw))) {
      const back = loadLast(storage);
      if (back && back.data.chars.length) {
        restored = { n: back.data.chars.length, why: raw == null ? 'missing' : 'unreadable', at: back.at };
        try { const s = JSON.stringify(back.data); storage.setItem(CHAR_KEY, s); lastRaw = s; } catch { /* it still loads from memory */ }
        return back.data;
      }
    }
    // keep the old blob once, then write the new one so the next load is a plain v2 load
    if (migrated && raw != null) {
      try { if (storage.getItem(CHAR_KEY + '.v1') == null) storage.setItem(CHAR_KEY + '.v1', String(raw)); } catch { /* full or blocked */ }
      // every hero as it was before the format changed, in the automatic backups (Restore hero lists them by date)
      try { const old = JSON.parse(String(raw)); for (const c of (old && Array.isArray(old.chars) ? old.chars : []).filter(validChar)) takeSnap(storage, c, 'update', { sv: old.v | 0 }); } catch { /* unreadable: the .v1 copy still has it */ }
      try { const s = JSON.stringify(data); storage.setItem(CHAR_KEY, s); lastRaw = s; } catch { /* the migrated list still loads from memory */ }
    }
    return data;
  };
  let data = read();
  let lockSeq = 0;
  // heroes lane: the list as stored, when another tab changed it since this tab last read or wrote it. A missing, torn or
  // newer blob is not taken (this tab keeps its own list; its next write mends a torn one, as it always did).
  const sync = () => {
    if (!storage) return false;
    let raw = null;
    try { raw = storage.getItem(CHAR_KEY); } catch { return false; }
    if (raw == null || raw === lastRaw) return false;
    const m = migrate(raw);
    if (m.bad) return false;
    data = m.data; lastRaw = raw;
    return true;
  };
  // heroes lane: this tab's stamps. A hero this tab entered (touch) is saved only while the stored stamp is still this one.
  const tab = Math.random().toString(36).slice(2, 8) || 'tab';
  let stampSeq = 0;
  const stamp = () => `${tab}.${++stampSeq}`;
  const taken = new Map();                       // hero id -> the stamp this tab gave it when it entered
  const conflicts = new Set();                   // heroes this tab stopped saving (another tab entered them since)
  const stale = (c) => taken.has(c.id) && c.ws !== taken.get(c.id);
  const mine = new Map();                        // hero id -> progressOf the hero as this tab last saved or entered it
  const seen = new Map();                        // hero id -> { sig, at }: the other tab's stamp and played time, and since when
  const keepMine = (c) => { if (taken.has(c.id)) mine.set(c.id, progressOf(c)); };
  // heroes this tab let go of (release): it does not take them back by itself. A closing page saves once more AFTER
  // pagehide (visibilitychange comes later), and that save must not put the stamp back (found in the browser).
  const letGo = new Set();
  // verify fix (Medium 1): take a stale hero back when the other tab has let go and the stored hero has no newer play
  // (read from the list as stored: this tab adds its own play time to the copy in memory before it saves)
  const storedHero = (id) => { try { const o = JSON.parse(lastRaw); return (o && Array.isArray(o.chars) ? o.chars : []).find((x) => isObj(x) && x.id === id) || null; } catch { return null; } };
  const retake = (c) => {
    if (letGo.has(c.id)) return false;
    const was = storedHero(c.id) || c;
    if (mine.get(c.id) !== progressOf(was)) return false;   // played since in the other tab: never written over
    const sig = `${was.ws || ''}|${was.played || 0}`, t = now(), s = seen.get(c.id);
    if (!s || s.sig !== sig) seen.set(c.id, { sig, at: t });
    if (was.ws && !(s && s.sig === sig && t - s.at >= quietMs)) return false;
    c.ws = stamp(); taken.set(c.id, c.ws); seen.delete(c.id);
    if (conflicts.delete(c.id) && onResume) try { onResume(c.id, c); } catch { /* the caller's notice only */ }
    return true;
  };
  const failed = () => { if (onWriteFail) try { onWriteFail(); } catch { /* the caller's notice only */ } };
  // descentfix1: away = locked in memory, or a live Descent run stored for this very hero (a reload starts with no locks, and
  // the Heroes screen comes before the run is put back: a delete or a restore over the hero then would leave the run to
  // resume against another hero). A stored run whose hero has since changed (its fingerprint) holds nothing back.
  const away = (id) => locks.has(id) || !!storedLiveRun(storage, data.chars.find((c) => c.id === id));
  const awayIds = () => { const s = liveRunIds(storage, data.chars); for (const id of locks.keys()) s.add(id); return s; };   // descentfix2
  const write = () => {
    try { if (storage) { const s = JSON.stringify(data); storage.setItem(CHAR_KEY, s); lastRaw = s; } return true; } catch { failed(); return false; }
  };
  return {
    get data() { return data; },
    reload() { data = read(); return data; },
    /** heroes lane: take the list as stored when another tab changed it (a 'storage' event, the Heroes screen). */
    sync() { return sync(); },
    /** heroes lane: { n, why: 'missing' | 'unreadable', at } when this load brought the list back from the last good copy. */
    get restored() { return restored; },
    /** heroes lane: this tab stopped saving hero `id` because another tab entered it since. */
    conflicted(id) { return conflicts.has(id); },
    /** heroes lane: this tab lets go of hero `id` (the tab closes or leaves the world): its stamp comes off the stored hero,
     *  so a tab still holding the hero takes it back at its next save (when it holds all the stored play). */
    release(id) {
      sync();
      const c = data.chars.find((o) => o.id === id);
      if (!c || !taken.has(id) || c.ws !== taken.get(id)) return false;
      letGo.add(id); delete c.ws; write();
      return true;
    },
    /** heroes lane: the page is shown again after release (the back-forward cache): its next save may take the hero
     *  back, on the same terms as any stale tab (no newer play stored). */
    reclaim(id) { return letGo.delete(id); },
    /** heroes lane: keep the list as it is now as the last good copy (LAST_KEY). */
    keepLast(now = Date.now()) { sync(); return keepLast(storage, data, now); },
    /** Most recently played first. */
    list() { return [...data.chars].sort((a, b) => b.lastPlayedSeq - a.lastPlayedSeq || a.id - b.id); },
    get(id) { return data.chars.find((c) => c.id === id) || null; },
    full() { return data.chars.length >= MAX_CHARS; },
    add({ name, cls, look, start = null, app = null, species = null }) {
      sync();                                    // heroes lane: a hero made in another tab counts (its name, the slots)
      if (data.chars.length >= MAX_CHARS) return { ok: false, reason: `You can keep ${MAX_CHARS} heroes on this PC.` };
      const v = validateName(name, data.chars);
      if (!v.ok) return v;
      if (!CLASS_IDS.includes(cls)) return { ok: false, reason: 'Pick a class.' };
      const c = { id: data.nextId++, name: v.name, cls, look: Math.max(0, Math.min(LOOKS - 1, look | 0)), level: 1, xp: 0,
        zone: null, x: null, y: null, createdSeq: ++data.seq, lastPlayedSeq: data.seq,
        ...(start === 'realm' || start === 'willowmere' ? { start } : {}),     // big world: the class's start realm or Willowmere (optional)
        ...(clampApp(app) ? { app: clampApp(app) } : {}),                      // wave 6: the hero's own look (optional; the save version is unchanged)
        ...(typeof species === 'string' && /^[a-z][a-z0-9_]{0,23}$/.test(species) ? { species } : {}) };   // species slice 1 (?species=1; optional, old builds ignore it)
      data.chars.push(c);
      write();
      return { ok: true, char: c };
    },
    remove(id) {
      sync();
      if (away(id)) return false;
      const n = data.chars.length;
      data.chars = data.chars.filter((c) => c.id !== id);
      write();
      // heroes lane: a deleted hero leaves the last good copy too, so a later restore from it never brings it back
      if (data.chars.length < n) { try { if (storage && storage.getItem(LAST_KEY) != null) keepLast(storage, data); } catch { /* full or blocked */ } }
      return data.chars.length < n;
    },
    update(id, patch) {
      sync();                                    // heroes lane: never write another tab's newer list back to an old one
      const c = data.chars.find((o) => o.id === id); if (!c) return null;
      const heroPatch = isObj(patch) && HERO_FIELDS.some((k) => own(patch, k));
      if (heroPatch && away(id)) return null;   // BACKLOG 219: put away for a run (descentfix2: or stored live)
      // heroes lane: another tab entered this hero since this tab did: its save is newer, so this tab stops saving the hero
      if (heroPatch && stale(c) && !retake(c)) {
        if (!conflicts.has(id)) { conflicts.add(id); if (onConflict) try { onConflict(id, c); } catch { /* the caller's notice only */ } }
        return null;
      }
      Object.assign(c, patch); if (patch && isObj(patch.state)) mirrorTitles(data, awayIds());
      if (heroPatch) keepMine(c);
      write(); return c;
    },   // cap 50: titles mirror on a save
    /** BACKLOG 219: lock hero `id` for a Long Descent run; returns the token unlock() and writeLocked() need. */
    lock(id) { if (!data.chars.some((o) => o.id === id)) return null; const t = { id, at: ++lockSeq }; locks.set(id, t); return t; },
    unlock(id, token) { if (locks.get(id) === token) locks.delete(id); return !locks.has(id); },
    locked(id) { return locks.has(id); },
    /** The ONLY write to a locked hero (row 219 piece 1 slice 2, the Deepfound drop writer): mutate(c) changes the stored
     *  hero in place, once, and it is written at once. false without the lock's token or when storage refused. */
    writeLocked(id, token, mutate) {
      if (!token || locks.get(id) !== token || typeof mutate !== 'function') return false;
      sync();                                    // heroes lane: the change goes onto the list as stored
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
    /** The hero was picked to play (ui.js enter): last played order, and (heroes lane) this tab's stamp on it, so an older
     *  tab still holding the hero stops saving it. */
    touch(id) {
      sync();
      const c = data.chars.find((o) => o.id === id); if (!c) return null;
      c.lastPlayedSeq = ++data.seq;
      c.ws = stamp(); taken.set(id, c.ws); conflicts.delete(id); seen.delete(id); letGo.delete(id); keepMine(c);
      write();
      return c;
    },
    /** Bring a hero from a backup (src/ui/backup.js decodeHero gives a v2 hero). Never overwrites unasked:
     *  { as: 'new', name? } adds it with a new id on this device (name defaults to the hero's own; it must be free);
     *  { as: 'replace', id } puts it in place of hero `id` (same id; the caller snapshots the old one first). */
    importChar(hero, { as = 'new', id = null, name = null } = {}) {
      if (!validChar(hero)) return { ok: false, reason: 'That is not a hero.' };
      sync();
      const c = JSON.parse(JSON.stringify(hero));
      c.ws = stamp();                            // heroes lane: a tab still playing the hero it replaces stops saving it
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

// ---------------------------------------------------------------- heroes lane: ask the browser to keep the saves
/** Ask the browser not to clear this site's storage when the device runs low (navigator.storage.persist). Never throws.
 *  Resolves to true (kept), false (not granted), or null (not asked: no such thing, Firefox, or asked before).
 *  verify fix (Medium 2): asked at most ONCE A DEVICE (PERSIST_KEY in `storage` is set before the ask, so a thrown or
 *  hung ask counts too), and never on Firefox, the one browser that may show the player a permission prompt for it
 *  (Chrome and Safari decide by themselves, with no prompt). Without `storage` it is once a page. ui.js asks only once
 *  a hero has 10 minutes of play (Chrome grants it to a site that is used, so an ask on the first minute is wasted). */
export const PERSIST_KEY = 'lexicon_realms.persist_asked';
export const mayPrompt = (nav) => /Firefox\/|FxiOS/.test(String((nav && nav.userAgent) || ''));
let persistAsk = null;
export function askPersist(nav = typeof navigator !== 'undefined' ? navigator : null, storage = null, now = Date.now()) {
  if (persistAsk) return persistAsk;
  const s = nav && nav.storage;
  if (!s || typeof s.persist !== 'function' || mayPrompt(nav)) return (persistAsk = Promise.resolve(null));
  let before = false;
  try { before = !!storage && storage.getItem(PERSIST_KEY) != null; } catch { before = true; }   // unreadable: do not ask
  if (before) return (persistAsk = Promise.resolve(null));
  try { if (storage) storage.setItem(PERSIST_KEY, String(now)); } catch { return (persistAsk = Promise.resolve(null)); }   // cannot mark it: do not ask
  persistAsk = (async () => {
    try { if (typeof s.persisted === 'function' && (await s.persisted())) return true; return !!(await s.persist()); } catch { return false; }
  })();
  return persistAsk;
}
/** Tests only: forget that persist was asked. */
export function _resetPersistAsk() { persistAsk = null; }
