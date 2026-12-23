// The Long Descent's run flow (BACKLOG 219, slice 1): the door, the temporary run hero, landings, stop and carry on, the
// end. The ONLY code that swaps the hero in the world. No DOM, no sim imports: main.js passes the hooks, and the node
// tests pass the same hooks around a real world, a real char store and a fake storage that can die at any write.
//
//   const F = createDescentFlow(hooks)
//   F.go()                 at the door: put the real hero away safely, then make the run hero (queued; pump() runs it)
//   F.carryOn()            at the door with a stopped run: the run hero back at its landing
//   F.stop()               at a landing: keep the run for later, the real hero back at the door
//   F.walkOut()            anywhere in the run: the run ends, the end card
//   F.boot()               the hero just entered the world: a live run (a crash, a reload, a quit) resumes at its landing
//   F.onEvent(ev)          the sim's descent events (landing: write the record; end: the run hero fell)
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
//   landing: the run record (landing 5, the run hero's save) -> died before it: back at floor 1, the hero untouched
//   end:     the run record without the run (the best floor) -> died before it: the run resumes at its landing
//            then unlock, and the real hero comes back from its slot exactly as stored
import { createRunStore, hidOf } from './run_store.js';

export function createDescentFlow(H) {
  const runs = createRunStore(H.storage);
  const queue = [];
  let active = null;               // { hid, charId, runId, rec, token }
  let lastCard = null;
  const say = (t) => { if (H.toast) H.toast(t); };
  const charNow = () => { const id = H.charId(); return id != null ? H.store.get(id) : null; };
  const door = () => H.door || null;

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
    const ok = H.world.descent && H.world.descent.start(id, { seed: rec.seed, landing: rec.landing, deepest: rec.deepest, resume });
    if (!ok) {   // the floor would not build: nothing is lost, the real hero comes back
      H.removeHero(id);
      H.store.unlock(rec.charId, token);
      H.addHero({ ...H.specFor(H.store.get(rec.charId)), offlineSecs: 0 });
      runs.drop(rec.hid);
      say('The Descent could not open. Your hero is safe.');
      return false;
    }
    active = { hid: rec.hid, charId: rec.charId, runId: id, rec, token };
    return true;
  }
  function swapOut() {
    if (!active) return;
    const { charId, runId, token } = active;
    if (H.world.get(runId)) H.removeHero(runId);
    H.store.unlock(charId, token);
    active = null;
    const c = H.store.get(charId);
    // the real hero exactly as it was put away (no rest XP for the time spent in the run)
    if (c) H.addHero({ ...H.specFor(c), offlineSecs: 0 });
  }

  // ---------------------------------------------------------------- the steps (queued, run by pump between ticks)
  function doGo() {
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
    const rec = { v: 1, hid: hidOf(c), charId: c.id, name: c.name, cls: c.cls, look: c.look | 0, ...(c.app || (c.state && c.state.app) ? { app: c.app || c.state.app } : {}),
      seed: H.newSeed() >>> 0, phase: 'live', landing: 1, deepest: 1, hero: null, door: d ? { zone: d.zone, x: d.x, y: d.y } : null };
    if (!runs.put(rec)) { say('There is no room to save a run on this device.'); return false; }   // 2. the run record
    return swapIn(rec, false);                                                                        // 3. lock, swap
  }
  function doCarryOn() {
    if (active) return false;
    const c = charNow();
    const rec = c && runs.get(hidOf(c));
    if (!rec) return false;
    if (H.solo && !H.solo()) { say('The Descent is for one hero for now. Leave the group first.'); return false; }
    H.saveReal();
    rec.phase = 'live';
    if (!runs.put(rec)) { say('There is no room to save a run on this device.'); return false; }
    return swapIn(rec, true);
  }
  function landingRec() {
    const e = H.world.get(active.runId);
    if (!e || !e.descent) return null;
    const hero = H.heroSave(active.runId, { run: true });
    if (!hero) return null;
    return { ...active.rec, landing: e.descent.floor, deepest: e.descent.deepest, hero };
  }
  function doLanding() {
    if (!active) return false;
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
    const res = runs.end(active.hid, { deepest, cls: active.rec.cls });
    lastCard = { reason, floor, deepest: res.deepest, best: res.best, newBest: res.newBest, cls: active.rec.cls, name: active.rec.name };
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
    if (H.solo && !H.solo()) return false;
    const ok = swapIn(rec, true);
    if (ok) say(rec.landing > 1 ? `Back at the floor ${rec.landing} landing.` : 'Back at the start of floor 1.');
    return ok;
  }

  const enqueue = (fn) => { queue.push(fn); return true; };
  return {
    go: () => enqueue(doGo),
    carryOn: () => enqueue(doCarryOn),
    stop: () => enqueue(doStop),
    walkOut: () => enqueue(() => doEnd('out')),
    boot: () => enqueue(doBoot),
    pump() {
      // a run hero that fell or left without its end event reaching us (a death between steps) still ends the run
      if (active && !queue.length) { const e = H.world.get(active.runId); if (!e || e.descent && e.descent.over) queue.push(() => doEnd(e ? e.descent.over : 'out')); }
      const list = queue.splice(0); let n = 0; for (const fn of list) { if (fn()) n++; } return n;
    },
    onEvent(ev) {
      if (!active || ev.type !== 'descent' || ev.id !== active.runId) return;
      if (ev.kind === 'landing' && !ev.resumed) enqueue(doLanding);
      else if (ev.kind === 'end') enqueue(() => doEnd(ev.reason || 'fell'));
    },
    onLogout() {
      if (!active) return;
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
      return { stopped: rec && rec.phase === 'paused' ? { landing: rec.landing, deepest: rec.deepest } : null, best: runs.best(hid), active: !!active };
    },
    get card() { return lastCard; },
    clearCard() { lastCard = null; },
    runs,
  };
}
