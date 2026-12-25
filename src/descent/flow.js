// The Long Descent's run flow (BACKLOG 219, slice 1): the door, the temporary run hero, landings, stop and carry on, the
// end. The ONLY code that swaps the hero in the world. No DOM, no sim imports: main.js passes the hooks, and the node
// tests pass the same hooks around a real world, a real char store and a fake storage that can die at any write.
//
//   const F = createDescentFlow(hooks)
//   F.go({ carry })        at the door: put the real hero away safely, then make the run hero (queued; pump() runs it).
//                          carry: up to 2 of the real hero's Deepfound pieces, as refs { slot } (worn) or { uid } (bag);
//                          the run gets copies (made the run hero's level); the real pieces never leave the hero's slot
//   F.carryOn()            at the door with a stopped run: the run hero back at its landing
//   F.stop()               at a landing: keep the run for later, the real hero back at the door
//   F.walkOut()            anywhere in the run: the run ends, the end card
//   F.boot()               the hero just entered the world: a live run (a crash, a reload, a quit) resumes at its landing
//   F.onEvent(ev)          the sim's descent events (landing: write the record; end: the run hero fell; deep: a boss
//                          floor's award for the REAL hero, written ONCE through src/descent/drop_writer.js)
//   F.onLogout()           Quit to title or a guest sent home mid-run: the record stays live, the lock goes
//   F.pump()               main.js tick(), before input: run the queued step (never inside world.step)
//   F.active / F.state()   the run in play (null outside), and the door card's view of a stopped run and the best floor
//
// hooks: { storage, store (createCharStore), world, specFor(c), heroSave(id, { run }), addHero(spec) -> id, removeHero(id),
//          heroId(), charId(), saveReal(), newSeed(), solo(), toast(text), onEnd(card), now? }
//
// Order of writes, and what a tab that dies between any two of them leaves (qa/tests/descent_save.test.mjs proves each):
//   go:      1. saveReal(): the real hero at the door, in its slot (unlocked; the last write to the slot before the run)
//            2. the run record (landing 1)            -> died before 2: no run, the hero at the door
//            3. lock the slot, swap in the run hero   -> died after 2: the run resumes at floor 1 on the next load
//   deep:    the real hero's slot through writeLocked (its write-ahead copy, then the list, then the copy goes) -> died
//            before it: the hero without the award, and the run goes back to its last landing, so the boss falls again and
//            the same award (same drop id) is written then; died after it: the hero has it, and a replay finds the id taken
//   landing: the run record (landing 5 or 10, the run hero's save) -> died before it: back at the last landing, the hero
//            untouched (but for an award already written)
//   end:     the run record without the run (the best floor) -> died before it: the run resumes at its landing
//            then unlock, and the real hero comes back from its slot exactly as stored
import { createRunStore, hidOf, heroFp, CARRY_MAX } from './run_store.js';
import { writeDeepfound, deepOf } from './drop_writer.js';

// SCOTT: a draft line (descentfix1): a stored run whose hero is no longer the same (deleted and made again, or restored over)
export const W_GONE = 'That Descent run was for a hero who is not here now, so the run has ended. No hero was changed.';

export function createDescentFlow(H) {
  const runs = createRunStore(H.storage);
  const queue = [];
  let active = null;               // { hid, charId, runId, rec, token }
  let lastCard = null;
  const say = (t) => { if (H.toast) H.toast(t); };
  const charNow = () => { const id = H.charId(); return id != null ? H.store.get(id) : null; };
  const door = () => H.door || null;
  // descentfix1: is the stored hero still the one the run started from? (run_store.js heroFp; a record without one is older)
  const sameHero = (rec, c) => !!c && hidOf(c) === rec.hid && c.cls === rec.cls && (rec.fp == null || rec.fp === heroFp(c));

  function runSpec(rec) {
    const d = rec.door || {};
    const at = d.zone ? { zone: d.zone, x: d.x, y: d.y } : {};
    if (!rec.hero) return { name: rec.name, cls: rec.cls, look: rec.look | 0, ...(rec.app ? { app: rec.app } : {}), level: 1, ...at };
    // the run hero at its landing: its own save, never the real hero's travel, rest or mounts
    const s = H.specFor({ name: rec.name, cls: rec.cls, look: rec.look, app: rec.app, state: rec.hero });
    return { ...s, ...at, lanternStone: false, newHero: false, offlineSecs: 0, rest: null, home: null, flights: null, mounts: null, mountPick: null, chest: null };
  }
  function swapIn(rec, resume) {
    const c = H.store.get(rec.charId);
    if (!c || hidOf(c) !== rec.hid) return false;
    const token = H.store.lock(rec.charId);
    if (!token) return false;
    const old = H.heroId();
    if (old != null) H.removeHero(old);
    const id = H.addHero(runSpec(rec));
    // the real hero as stored now (its level, the boss floors it has beaten): Deepfound pieces are made for it
    const real = c.state ? { level: c.state.level | 0 || 1, cleared: deepOf(c.state).cleared } : null;
    const ok = H.world.descent && H.world.descent.start(id, { seed: rec.seed, landing: rec.landing, deepest: rec.deepest, resume,
      rid: rec.rid || String(rec.seed), real, carry: rec.carry || [], keeps: rec.keeps || [] });
    if (!ok) {   // the floor would not build: nothing is lost, the real hero comes back
      H.removeHero(id);
      H.store.unlock(rec.charId, token);
      H.addHero({ ...H.specFor(H.store.get(rec.charId)), offlineSecs: 0 });
      runs.drop(rec.hid);
      say('The Descent could not open. Your hero is safe.');
      return false;
    }
    active = { hid: rec.hid, charId: rec.charId, runId: id, rec, token, owed: Array.isArray(rec.owed) ? JSON.parse(JSON.stringify(rec.owed)) : [] };
    payOwed();                                       // an award a full device refused before the last landing was saved
    return true;
  }
  /** Write the real hero's award once (drop_writer.js). A refused write (a full device) is owed and tried again at the
   *  next landing and before the run ends, while the token still opens the slot. */
  function payOwed() {
    if (!active) return true;
    // a sweep: an award whose event never reached the flow (a kill between world steps) is still on the run hero; the
    // writer is once-only by drop id, so an award already written is 'already' and nothing more
    const e = H.world.get(active.runId);
    for (const d of (e && e.descent && e.descent.deep) || []) {
      if (d && d.award && !active.owed.some((o) => o.id === d.award.id) && H.store.get(active.charId)
        && !deepOf(H.store.get(active.charId).state).taken.includes(d.award.id)) active.owed.push(d.award);
    }
    if (!active.owed.length) return true;
    if (!sameHero(active.rec, H.store.get(active.charId))) return false;   // descentfix1: never write to another hero
    const left = [];
    for (const a of active.owed) { const r = writeDeepfound(H.store, active.charId, active.token, a); if (r === 'refused') left.push(a); else if (r === 'written') say(deepLine(a)); }
    active.owed = left;
    return !left.length;
  }
  const deepLine = (a) => [a.item ? 'A Deepfound piece is yours to keep. It waits for your hero at the door.' : '',
    a.mark ? `Floor ${a.mark}: your hero now bears its depth mark and title.` : ''].filter(Boolean).join(' ');
  function doDeep(a) {
    if (!active || !a) return false;
    if (!sameHero(active.rec, H.store.get(active.charId))) { active.owed.push(a); return false; }   // descentfix1: never another hero
    const r = writeDeepfound(H.store, active.charId, active.token, a);
    if (r === 'written') say(deepLine(a));
    else if (r === 'refused') { active.owed.push(a); say('Your Deepfound piece could not be saved yet. It will be tried again at the landing.'); }
    return r === 'written';
  }
  /** The run's copies of up to 2 Deepfound pieces the real hero holds (worn: { slot }, in a bag: { uid }). */
  function carryOf(c, refs) {
    const out = [], st = c && c.state;
    if (!st || !Array.isArray(refs)) return out;
    const seen = new Set();
    for (const r of refs.slice(0, CARRY_MAX)) {
      const slot = r && r.slot != null ? (st.equip || {})[r.slot] : r && r.uid != null ? (st.bag || []).find((x) => x && x.uid === r.uid) : null;
      if (!slot || typeof slot !== 'object' || !slot.inst || !slot.inst.deep || slot.inst.carried) continue;
      const key = JSON.stringify(slot);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ item: slot.item, inst: JSON.parse(JSON.stringify(slot.inst)) });
    }
    return out;
  }
  function swapOut() {
    if (!active) return;
    payOwed();
    const { charId, runId, token } = active;
    if (H.world.get(runId)) H.removeHero(runId);
    H.store.unlock(charId, token);
    active = null;
    const c = H.store.get(charId);
    // the real hero exactly as it was put away (no rest XP for the time spent in the run)
    if (c) H.addHero({ ...H.specFor(c), offlineSecs: 0 });
  }

  // ---------------------------------------------------------------- the steps (queued, run by pump between ticks)
  function doGo(opts = {}) {
    if (active) return false;
    if (H.solo && !H.solo()) { say('The Descent is for one hero for now. Leave the group first.'); return false; }
    const c0 = charNow();
    if (!c0) return false;
    const live = runs.get(hidOf(c0));
    if (live && live.phase === 'paused') runs.end(live.hid, { deepest: live.deepest, cls: live.cls });   // a new run ends the stopped one
    H.saveReal();                                     // 1. the real hero, at the door, in its own slot
    const c = charNow();
    if (!c || !c.state || H.store.locked(c.id)) { say('Your hero could not be saved, so the Descent stays shut.'); return false; }
    const d = door();
    const seed = H.newSeed() >>> 0;
    const carry = carryOf(c, opts.carry);
    const rec = { v: 1, hid: hidOf(c), charId: c.id, name: c.name, cls: c.cls, look: c.look | 0, ...(c.app || (c.state && c.state.app) ? { app: c.app || c.state.app } : {}),
      seed, rid: String(seed), phase: 'live', landing: 1, deepest: 1, hero: null, door: d ? { zone: d.zone, x: d.x, y: d.y } : null, fp: heroFp(c),
      ...(carry.length ? { carry } : {}) };
    if (!runs.put(rec)) { say('There is no room to save a run on this device.'); return false; }   // 2. the run record
    return swapIn(rec, false);                                                                        // 3. lock, swap
  }
  function doCarryOn() {
    if (active) return false;
    const c = charNow();
    const rec = c && runs.get(hidOf(c));
    if (!rec) return false;
    if (H.solo && !H.solo()) { say('The Descent is for one hero for now. Leave the group first.'); return false; }
    if (rec.cls !== c.cls) { runs.drop(rec.hid); say(W_GONE); return false; }   // descentfix1: a stopped run of another class: not this hero's
    H.saveReal();
    rec.phase = 'live';
    rec.fp = heroFp(charNow());   // descentfix1: the hero as it goes back in (it played since it stopped)
    if (!runs.put(rec)) { say('There is no room to save a run on this device.'); return false; }
    return swapIn(rec, true);
  }
  function landingRec() {
    const e = H.world.get(active.runId);
    if (!e || !e.descent) return null;
    const hero = H.heroSave(active.runId, { run: true });
    if (!hero) return null;
    const out = { ...active.rec, landing: e.descent.floor, deepest: e.descent.deepest, hero, keeps: [...(e.descent.keeps || [])] };
    if (active.owed.length) out.owed = JSON.parse(JSON.stringify(active.owed)); else delete out.owed;
    return out;
  }
  function doLanding() {
    if (!active) return false;
    payOwed();
    const rec = landingRec();
    if (!rec) return false;
    if (!runs.put(rec)) { say('This landing could not be saved. Carry on with care.'); return false; }
    active.rec = rec;
    say('The landing is saved. You can stop here and carry on later.');
    return true;
  }
  function doStop() {
    if (!active) return false;
    const e = H.world.get(active.runId);
    if (!e || !e.descent || e.dead) return false;
    const h = H.world.descent.hudOf(e);
    if (!h || !h.landing) { say('You can stop at a landing.'); return false; }
    const rec = landingRec();
    if (!rec) return false;
    rec.phase = 'paused';
    if (!runs.put(rec)) { say('The run could not be saved, so it goes on.'); return false; }
    swapOut();
    say('Your descent waits at the landing. Come back to the door to carry on.');
    return true;
  }
  function doEnd(reason) {
    if (!active) return false;
    const e = H.world.get(active.runId);
    const deepest = e && e.descent ? e.descent.deepest : active.rec.deepest;
    const floor = e && e.descent ? e.descent.floor : active.rec.landing;
    payOwed();                                        // before the run record goes: a refused award still has its token
    const res = runs.end(active.hid, { deepest, cls: active.rec.cls });
    lastCard = { reason, floor, deepest: res.deepest, best: res.best, newBest: res.newBest, cls: active.rec.cls, name: active.rec.name,
      deep: e && e.descent ? (e.descent.deep || []).map(({ award: _a, ...x }) => x) : [], keeps: e && e.descent ? (e.descent.keeps || []).length : 0 };
    swapOut();
    if (H.onEnd) H.onEnd(lastCard);
    return true;
  }
  function doBoot() {
    if (active) return false;
    const c = charNow();
    if (!c) return false;
    if (runs.bad) say('A Descent run could not be read, so it has ended. Your hero is safe.');
    const rec = runs.get(hidOf(c));
    if (!rec || rec.phase !== 'live') return false;
    // descentfix1: the run resumes only for the hero it started from. A hero deleted and made again, or a backup restored over
    // it after a reload, is another hero: the run ends here, nothing is written to any hero, and the player is told
    if (!sameHero(rec, c)) { runs.drop(rec.hid); say(W_GONE); return false; }
    if (H.solo && !H.solo()) return doPark(false);   // descentfix2: in a group the run cannot go on: it waits, the hero may save
    const ok = swapIn(rec, true);
    if (ok) say(rec.landing > 1 ? `Back at the floor ${rec.landing} landing.` : 'Back at the start of floor 1.');
    return ok;
  }

  /** descentfix2: the hero in play has its run stored live, but the run will not go on here (main.js enterWorld: the door
   *  shut, no ?descent=1; a friend's game; doBoot: a group). The store refuses every hero write while a run is stored live
   *  (save.js away), so the run waits at its landing, as Stop leaves it, and the hero's own play saves again. Carry on at
   *  the door takes it back. Writes the run record only, and only for this very hero's live run. `quiet`: nothing is said
   *  (the door is shut, so the Descent is not shown). */
  function doPark(quiet) {
    if (active) return false;
    const c = charNow();
    const rec = c && runs.get(hidOf(c));
    if (!rec || rec.phase !== 'live' || !sameHero(rec, c)) return false;
    rec.phase = 'paused';
    if (!runs.put(rec)) return false;
    if (!quiet) say('Your descent waits at its landing. Come back to the door to carry on.');
    return true;
  }

  const enqueue = (fn) => { queue.push(fn); return true; };
  return {
    go: (opts) => enqueue(() => doGo(opts || {})),
    carryOn: () => enqueue(doCarryOn),
    stop: () => enqueue(doStop),
    walkOut: () => enqueue(() => doEnd('out')),
    boot: () => enqueue(doBoot),
    park: (o) => doPark(!!(o && o.quiet)),   // descentfix2: at once, not queued (it never touches the world; a guest tab runs no pump)
    pump() {
      // a run hero that fell or left without its end event reaching us (a death between steps) still ends the run
      if (active && !queue.length) { const e = H.world.get(active.runId); if (!e || e.descent && e.descent.over) queue.push(() => doEnd(e ? e.descent.over : 'out')); }
      const list = queue.splice(0); let n = 0; for (const fn of list) { if (fn()) n++; } return n;
    },
    onEvent(ev) {
      if (!active || ev.type !== 'descent' || ev.id !== active.runId) return;
      if (ev.kind === 'deep') enqueue(() => doDeep(ev.award));   // first, before a landing it may share a step with
      else if (ev.kind === 'landing' && !ev.resumed) enqueue(doLanding);
      else if (ev.kind === 'end') enqueue(() => doEnd(ev.reason || 'fell'));
    },
    onLogout() {
      if (!active) return;
      payOwed();
      H.store.unlock(active.charId, active.token);   // the record stays live: the next time in, the run resumes at its landing
      active = null;
      queue.length = 0;
    },
    get active() { return active ? { hid: active.hid, charId: active.charId, runId: active.runId, seed: active.rec.seed, landing: active.rec.landing } : null; },
    isRunHero: (id) => !!active && active.runId === id,
    /** The door card's view: a stopped run (landing, deepest) and the hero's best floor. */
    state() {
      const c = charNow();
      if (!c) return null;
      const hid = hidOf(c), rec = runs.get(hid);
      const d = deepOf(c.state);
      return { stopped: rec && rec.phase === 'paused' ? { landing: rec.landing, deepest: rec.deepest, carry: (rec.carry || []).length } : null, best: runs.best(hid), active: !!active,
        mark: d.best, marks: d.marks, cleared: d.cleared, carryMax: CARRY_MAX };
    },
    get card() { return lastCard; },
    clearCard() { lastCard = null; },
    runs,
  };
}
