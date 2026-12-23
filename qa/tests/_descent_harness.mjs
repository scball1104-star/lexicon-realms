// The Long Descent's save harness (BACKLOG 219), shared by descent_save.test.mjs (slice 1: the run hero and the real
// hero's safety) and descent_drop.test.mjs (slice 2: Deepfound written once, carrying in, keepsakes, the depth mark).
// Not a test file (no .test.mjs). The game's own save code runs here: src/ui/save.js createCharStore, main.js specFor and
// saveState (read from main.js by _hero_io.mjs), src/descent/flow.js and run_store.js, around a real world, on a fake
// localStorage that can die after any write, refuse a write (full), or tear a write in half.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { createCharStore, CHAR_KEY, WAL_KEY } from '../../src/ui/save.js';
import { heroIO } from './_hero_io.mjs';
import { createDescentFlow } from '../../src/descent/flow.js';
import { RUN_KEY } from '../../src/descent/run_store.js';
import { parseDescentId } from '../../src/data/descent.js';

export const C = buildContent();
export const T0 = Date.UTC(2026, 11, 23, 17, 0, 0);
export const SEED = 123456;
export function cleanup() {
  for (const id of Object.keys(C.zones)) if (parseDescentId(id)) delete C.zones[id];
  for (const id of Object.keys(C.dungeons)) if (C.dungeons[id] && C.dungeons[id].descent) delete C.dungeons[id];
}

/** localStorage with a tab that dies: the first `dieAt` writes land, every later one is lost (the tab is gone). `quotaAt`:
 *  that one write throws (full) and later writes land. `tearAt`: that write lands half written and the tab dies with it,
 *  if it is a write the Descent makes: the run record, the write-ahead copy, or the hero list written under that copy
 *  (a locked write: the drop writer). A torn plain hero save is today's risk for every save in the game, not the
 *  Descent's, and setItem is all or nothing in the browser. removeItem is a write too (it can be lost with the tab). */
export function fakeStorage(init = {}, { dieAt = Infinity, quotaAt = 0, tearAt = 0 } = {}) {
  const m = new Map(Object.entries(init));
  const tearable = (k) => k === RUN_KEY || k === WAL_KEY || (k === CHAR_KEY && m.has(WAL_KEY));
  const S = {
    writes: 0, dead: false, keys: [], torn: [],
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      if (S.dead) throw new Error('the tab is gone');
      S.writes++; S.keys.push(k);
      if (S.writes === quotaAt) throw new Error('QuotaExceededError');
      if (S.writes === tearAt && tearable(k)) { m.set(k, String(v).slice(0, String(v).length >> 1)); S.dead = true; S.torn.push(k); throw new Error('torn'); }
      if (S.writes > dieAt) { S.dead = true; throw new Error('the tab is gone'); }
      m.set(k, String(v));
    },
    removeItem(k) {
      if (S.dead) throw new Error('the tab is gone');
      S.writes++; S.keys.push(`-${k}`);
      if (S.writes > dieAt) { S.dead = true; throw new Error('the tab is gone'); }
      m.delete(k);
    },
    dump: () => Object.fromEntries(m),
  };
  return S;
}

/** One page load of the game: a world, the char store and the run flow on `storage`, wired as main.js wires them. */
export function game(storage, { solo = true, seed = SEED } = {}) {
  const todo = [];
  const w = createWorld({ seed: 31, content: { ...C, spawns: [], nightSpawns: [] }, day: 20444, systems: [{ id: 'killer', tick: (ww) => { while (todo.length) todo.shift()(ww); } }] });
  const store = createCharStore(storage);
  const io = heroIO(w, C, T0);                     // main.js specFor and saveState, as they are
  const G = { w, store, storage, heroId: null, charId: null, toasts: [], cards: [], solo, todo, io, events: [] };
  const addHero = (spec) => { G.heroId = w.addPlayer(spec); return G.heroId; };
  // ui.saveProgress -> ui.saveHero(charId, saveState(playerId)), as the game does every 5 s, on beforeunload and when hidden
  G.saveProgress = () => {
    if (G.charId == null || !store.get(G.charId)) return;
    const e = io.saveState(G.heroId);
    if (!e) return;
    store.update(G.charId, { level: e.level, xp: e.xp || 0, zone: e.zone, zoneName: e.zone, x: e.tx, y: e.ty, state: e });
  };
  G.flow = createDescentFlow({ storage, store, world: w, door: C.descent.door, specFor: io.specFor,
    heroSave: (id, o) => io.saveState(id, o || {}), addHero,
    removeHero: (id) => { w.removePlayer(id); if (G.heroId === id) G.heroId = null; },
    heroId: () => G.heroId, charId: () => G.charId, saveReal: () => G.saveProgress(), newSeed: () => seed,
    solo: () => G.solo, toast: (t) => G.toasts.push(t), onEnd: (c) => G.cards.push(c) });
  G.step = (n = 1) => { const all = []; for (let i = 0; i < n; i++) { const ev = w.step(); all.push(...ev); G.events.push(...ev.filter((x) => x.type === 'descent')); for (const x of ev) G.flow.onEvent(x); G.flow.pump(); } return all; };
  /** Pick hero `id` on the Heroes screen and play (ui.enter -> hooks.enterWorld -> addHero(specFor(c)) -> descent.boot()). */
  G.enter = (id) => { G.charId = id; addHero(io.specFor(store.get(id))); G.flow.boot(); G.flow.pump(); G.step(1); return G.me(); };
  /** Quit to title (main.js logout hook: the flow first, then the hero leaves the world). */
  G.quit = () => { G.flow.onLogout(); if (G.heroId != null) w.removePlayer(G.heroId); G.heroId = null; G.charId = null; };
  G.me = () => (G.heroId != null ? w.get(G.heroId) : null);
  G.kill = (m, by) => { todo.push((ww) => ww.internals.combat.kill(m, by)); return G.step(1); };
  G.objs = (kind) => { const e = G.me(); return w.state.ents.filter((o) => e && o.zone === e.zone && o.kind === 'object' && o.dsc && o.dsc.kind === kind); };
  // the helpers below do nothing when there is nothing to do (a crash replay goes on after the tab is gone)
  G.clearFloor = () => {
    const e = G.me(); if (!e) return;
    for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === e.zone && !m.dead) todo.push((ww) => ww.internals.combat.kill(m, e));
    G.step(1);
    for (let i = 0; i < 150 && G.me() && G.me().inCombat; i++) G.step(1);
  };
  G.toStair = () => { G.clearFloor(); const e = G.me(), s = G.objs('stair')[0]; if (!e || !s) return []; e.x = s.x; e.y = s.y; return G.step(4); };
  G.takeChest = (k = 0) => { const e = G.me(), c = G.objs('chest')[k]; if (!e || !c) return []; e.x = c.x; e.y = c.y + 64; w.enqueue(G.heroId, { t: 'interact', id: c.id }); return G.step(1); };
  /** Take the chest that holds a find of `kind` ('gear' | 'keep'), if the floor has one. */
  G.takeKind = (kind) => { const k = G.objs('chest').findIndex((c) => c.dsc.find && c.dsc.find.kind === kind); return k < 0 ? [] : G.takeChest(k); };
  G.bossDown = () => { const e = G.me(); const b = e && w.state.ents.find((m) => m.kind === 'mob' && m.zone === e.zone && m.spawn && m.spawn.boss && !m.dead); return b ? G.kill(b, e) : []; };
  /** From wherever the run hero is, on to the landing after boss floor `to` (5 or 10): stairs, the boss, the landing. */
  G.downTo = (to) => {
    for (let guard = 0; guard < 30; guard++) {
      const e = G.me();
      if (!e || !e.descent || e.descent.over) return false;
      const z = parseDescentId(e.zone);
      if (!z) return false;
      if (z.landing && z.floor === to) return true;
      if (!z.landing && C.descent.isBossFloor(z.floor)) { G.bossDown(); G.clearFloor(); }
      G.toStair(); G.step(2);
    }
    return false;
  };
  return G;
}

export const charOf = (dump, id) => JSON.stringify((JSON.parse(dump[CHAR_KEY]).chars || []).find((c) => c.id === id));
/** The stored hero without what a Descent award adds (state.deep, Deepfound pieces waiting, the depth title): everything
 *  else must stay byte-identical through any run. */
export function plainOf(dump, id) {
  const c = JSON.parse(charOf(dump, id));
  const s = c.state;
  if (s) {
    delete s.deep;
    if (Array.isArray(s.pendingLoot)) s.pendingLoot = s.pendingLoot.filter((x) => !(x.inst && x.inst.deep));
    if (Array.isArray(s.titles)) { s.titles = s.titles.filter((t) => t !== 'deep_tenth'); if (!s.titles.length) delete s.titles; }
    if (s.title === 'deep_tenth') delete s.title;
  }
  return JSON.stringify(c);
}
/** What the awards gave the stored hero: Deepfound pieces by floor, the drop ids taken, the depth record, the titles. */
export function awardsOf(dump, id) {
  const s = JSON.parse(charOf(dump, id)).state || {};
  const pieces = (s.pendingLoot || []).filter((x) => x.inst && x.inst.deep);
  const byFloor = {};
  for (const x of pieces) byFloor[x.inst.deep.floor] = (byFloor[x.inst.deep.floor] || 0) + 1;
  return { pieces, byFloor, deep: s.deep || null, taken: (s.deep && s.deep.taken) || [], titles: s.titles || [], title: s.title || null };
}

/** A lived-in real hero standing at the door, saved: returns the storage dump at that moment and the hero's id. */
export function realHero({ name = 'Rowan', cls = 'warden', level = 14, prep = null } = {}) {
  const st = fakeStorage();
  const G = game(st);
  const r = G.store.add({ name, cls, look: 2 });
  assert(r.ok, 'hero made');
  const e = G.enter(r.char.id);
  G.w.setLevel(G.heroId, level);
  G.w.learnAll(G.heroId);
  e.gold = 321;
  e.quests = { ...(e.quests || {}), q_test_keep: { state: 'active', progress: { a: 2 } } };
  if (prep) prep(e, G);
  const d = C.descent.door;
  e.x = d.x * 256 + 128; e.y = d.y * 256 + 240;
  G.saveProgress();
  // a second page load and its first save: what the game makes of this hero on every load from now on
  const st2 = fakeStorage(st.dump());
  const G2 = game(st2);
  G2.enter(r.char.id); G2.step(5); G2.saveProgress();
  const st3 = fakeStorage(st2.dump());
  const G3 = game(st3);
  G3.enter(r.char.id); G3.step(5); G3.saveProgress();
  eq(charOf(st3.dump(), r.char.id), charOf(st2.dump(), r.char.id), 'a load and a save change nothing (the reference hero is stable)');
  return { dump: st2.dump(), id: r.char.id };
}
export const HERO_KEYS = ['level', 'xp', 'gold', 'bag', 'bags', 'equip', 'known', 'bar', 'talents', 'quests', 'questsDone', 'respecs', 'lantern', 'titles', 'renown', 'home', 'flights', 'mounts'];
export const heroView = (s) => JSON.stringify(HERO_KEYS.map((k) => [k, s ? s[k] : undefined]));
