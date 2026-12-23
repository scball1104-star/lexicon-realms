// BACKLOG 219, the Long Descent, slice 1: the temporary run hero and save safety (Scott's order: these first, before any
// drop can write to a real hero). The game's own save code runs here (src/ui/save.js createCharStore; main.js specFor
// and saveState, read from main.js by _hero_io.mjs; src/descent/flow.js; src/descent/run_store.js) around a real world,
// with a fake localStorage that can die after any write, refuse a write (full), or tear the run record's write in half.
//
//   (a) the real hero's stored save is byte-identical before and after a whole run, and the hero that comes back is the
//       same hero (level, XP, gold, bags, gear, skills, talents, quests);
//   (b) a tab that dies after ANY write of a whole run (and a torn or refused write) never leaves the real hero changed,
//       lost or swapped for the run hero: on the next load the hero is intact, and the run resumes at its last landing
//       (floor 1 start or the floor 5 landing) or has cleanly ended;
//   (c) a reload mid-floor goes back to the last landing;
//   (d) drop-out: closing the tab, Quit to title, a save from a co-op guest path, a lost end event: the hero is intact.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { createCharStore, CHAR_KEY, SAVE_VERSION, HERO_FIELDS } from '../../src/ui/save.js';
import { heroIO, HERO_IO_SOURCE } from './_hero_io.mjs';
import { createDescentFlow } from '../../src/descent/flow.js';
import { RUN_KEY, createRunStore, hidOf, validRun } from '../../src/descent/run_store.js';
import { writeDeepfound } from '../../src/descent/drop_writer.js';
import { parseDescentId } from '../../src/data/descent.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const C = buildContent();
const T0 = Date.UTC(2026, 11, 23, 17, 0, 0);
const SEED = 123456;
function cleanup() {
  for (const id of Object.keys(C.zones)) if (parseDescentId(id)) delete C.zones[id];
  for (const id of Object.keys(C.dungeons)) if (C.dungeons[id] && C.dungeons[id].descent) delete C.dungeons[id];
}

/** localStorage with a tab that dies: the first `dieAt` writes land, every later one is lost (the tab is gone). `quotaAt`:
 *  that one write throws (full) and later writes land. `tearAt`: that write, if it is the run record, lands half written,
 *  and the tab dies with it. setItem is otherwise all or nothing, as the browser's is. */
function fakeStorage(init = {}, { dieAt = Infinity, quotaAt = 0, tearAt = 0 } = {}) {
  const m = new Map(Object.entries(init));
  const S = {
    writes: 0, dead: false, keys: [],
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      if (S.dead) throw new Error('the tab is gone');
      S.writes++; S.keys.push(k);
      if (S.writes === quotaAt) throw new Error('QuotaExceededError');
      if (S.writes === tearAt && k === RUN_KEY) { m.set(k, String(v).slice(0, String(v).length >> 1)); S.dead = true; throw new Error('torn'); }
      if (S.writes > dieAt) { S.dead = true; throw new Error('the tab is gone'); }
      m.set(k, String(v));
    },
    removeItem: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m),
  };
  return S;
}

/** One page load of the game: a world, the char store and the run flow on `storage`, wired as main.js wires them. */
function game(storage, { solo = true } = {}) {
  const todo = [];
  const w = createWorld({ seed: 31, content: { ...C, spawns: [], nightSpawns: [] }, day: 20444, systems: [{ id: 'killer', tick: (ww) => { while (todo.length) todo.shift()(ww); } }] });
  const store = createCharStore(storage);
  const io = heroIO(w, C, T0);                     // main.js specFor and saveState, as they are
  const G = { w, store, storage, heroId: null, charId: null, toasts: [], cards: [], solo, todo, io };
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
    heroId: () => G.heroId, charId: () => G.charId, saveReal: () => G.saveProgress(), newSeed: () => SEED,
    solo: () => G.solo, toast: (t) => G.toasts.push(t), onEnd: (c) => G.cards.push(c) });
  G.step = (n = 1) => { const all = []; for (let i = 0; i < n; i++) { const ev = w.step(); all.push(...ev); for (const x of ev) G.flow.onEvent(x); G.flow.pump(); } return all; };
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
  G.bossDown = () => { const e = G.me(); const b = e && w.state.ents.find((m) => m.kind === 'mob' && m.zone === e.zone && m.spawn && m.spawn.boss && !m.dead); return b ? G.kill(b, e) : []; };
  return G;
}

/** A lived-in real hero standing at the door, saved: returns the storage dump at that moment and the hero's id. */
function realHero() {
  const st = fakeStorage();
  const G = game(st);
  const r = G.store.add({ name: 'Rowan', cls: 'warden', look: 2 });
  assert(r.ok, 'hero made');
  const e = G.enter(r.char.id);
  G.w.setLevel(G.heroId, 14);
  G.w.learnAll(G.heroId);
  e.gold = 321;
  e.quests = { ...(e.quests || {}), q_test_keep: { state: 'active', progress: { a: 2 } } };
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
const HERO_KEYS = ['level', 'xp', 'gold', 'bag', 'bags', 'equip', 'known', 'bar', 'talents', 'quests', 'questsDone', 'respecs', 'lantern', 'titles', 'renown', 'home', 'flights', 'mounts'];
const heroView = (s) => JSON.stringify(HERO_KEYS.map((k) => [k, s ? s[k] : undefined]));
const charOf = (dump, id) => JSON.stringify((JSON.parse(dump[CHAR_KEY]).chars || []).find((c) => c.id === id));

/** The whole run the crash test replays: in at the door, a chest, floors 1 to 5, the boss, the landing, stop for now,
 *  carry on, walk out. Tolerant: once the tab is dead nothing more lands, whatever the page goes on to do. */
function fullRun(G) {
  G.flow.go(); G.step(2);
  if (!G.flow.active) return 'refused';
  G.saveProgress();                         // the 5 s autosave while the run hero plays: never a hero save
  G.takeChest(1);
  for (let f = 2; f <= 5; f++) { G.toStair(); G.saveProgress(); }
  G.bossDown(); G.clearFloor(); G.toStair();   // the landing (its record is written by the flow)
  G.step(2);
  G.flow.stop(); G.step(1);                // stop for now: the real hero back at the door
  G.saveProgress();
  G.flow.carryOn(); G.step(2);             // carry on: the run hero back at the landing
  G.flow.walkOut(); G.step(2);             // walk out: the end card, the real hero back
  return 'done';
}

/** After a load: the real hero is intact; a run is either live at a landing (the run hero playing) or gone (the real hero
 *  playing). Walks a live run out and checks the real hero again. Returns 'none' | 'landing1' | 'landing5'. */
function checkLoad(dump, id, orig, origChar, label) {
  const G = game(fakeStorage(dump));
  eq(charOf(G.storage.dump(), id), origChar, `${label}: the stored real hero is byte-identical`);
  const e = G.enter(id);
  assert(e, `${label}: someone is playing`);
  eq(G.w.state.ents.filter((x) => x.kind === 'player').length, 1, `${label}: one hero in the world`);
  let out = 'none';
  if (G.flow.active) {
    assert(e.descent, `${label}: the run hero is playing`);
    assert(G.store.locked(id), `${label}: the real hero is locked away`);
    const z = parseDescentId(e.zone);
    assert(z, `${label}: in the Descent`);
    if (z.landing) { out = 'landing5'; eq(z.floor, 5, `${label}: the floor 5 landing`); assert(e.level >= 8, `${label}: the run hero's level kept`); }
    else { out = 'landing1'; eq(z.floor, 1, `${label}: floor 1`); eq(e.level, 1, `${label}: a fresh level 1 run hero`); }
    G.saveProgress();
    eq(charOf(G.storage.dump(), id), origChar, `${label}: a save while the run hero plays writes nothing`);
    G.flow.walkOut(); G.step(2);
    assert(!G.flow.active, `${label}: walked out`);
  } else {
    assert(!e.descent, `${label}: the real hero is playing`);
  }
  const back = G.me();
  assert(back && !back.descent && back.name === 'Rowan', `${label}: the real hero is back`);
  eq(heroView(G.io.saveState(G.heroId)), heroView(orig), `${label}: the real hero is the same hero`);
  eq(charOf(G.storage.dump(), id), origChar, `${label}: still byte-identical after the run ends`);
  return out;
}

export const tests = [
  {
    name: 'descent save (a): the real hero\'s save is byte-identical before and after a whole run, and the same hero comes back',
    fn() {
      try {
        const { dump, id } = realHero();
        const st = fakeStorage(dump);
        const G = game(st);
        G.enter(id);
        const before = st.getItem(CHAR_KEY);
        const orig = JSON.parse(before).chars.find((c) => c.id === id).state;
        G.flow.go(); G.step(2);
        assert(G.flow.active, 'in the run');
        const e = G.me();
        assert(e.descent && e.level === 1 && e.name === 'Rowan' && e.cls === 'warden', 'a level 1 run hero of the same class');
        const fresh = createWorld({ seed: 1, content: { ...C, spawns: [], nightSpawns: [] } });
        const f = fresh.get(fresh.addPlayer({ name: 'Zed', cls: 'warden', level: 1 }));
        eq(JSON.stringify(e.equip), JSON.stringify(f.equip), 'the run hero wears the starting gear');
        eq(e.gold | 0, 0, 'no gold'); eq((e.bag || []).filter(Boolean).length, (f.bag || []).filter(Boolean).length, 'starting bags');
        const skills = (e.known || []).filter((k) => C.abilities[k] && !C.abilities[k].passive);
        assert(skills.length <= (f.known || []).length && (f.known || []).length >= 2, 'the class\'s first skills');
        eq(JSON.stringify(e.known), JSON.stringify(f.known), 'the run hero knows a new hero\'s skills');
        assert(!e.lanternStone && !(e.mounts && Object.keys(e.mounts).length), 'no Lantern Stone, no mounts');
        eq(st.getItem(CHAR_KEY), before, 'putting the hero away wrote nothing over it');
        // a whole run, autosaves and all
        G.saveProgress();
        G.takeChest(0);
        for (let fl = 2; fl <= 5; fl++) { G.toStair(); G.saveProgress(); }
        G.bossDown(); G.clearFloor(); G.toStair(); G.step(2);
        const rec = JSON.parse(st.getItem(RUN_KEY)).runs[hidOf({ id, name: 'Rowan' })];
        assert(rec && rec.landing === 5 && rec.hero && rec.hero.level >= 8, 'the landing record holds the run hero, apart from the real one');
        eq(st.getItem(CHAR_KEY), before, 'mid-run: the real hero untouched');
        G.flow.walkOut(); G.step(2);
        assert(!G.flow.active && !G.store.locked(id), 'out, unlocked');
        eq(st.getItem(CHAR_KEY), before, 'after the run: byte-identical');
        const back = G.me();
        eq(back.name, 'Rowan'); assert(!back.descent, 'the real hero');
        eq(heroView(G.io.saveState(G.heroId)), heroView(orig), 'level, XP, gold, bags, gear, skills, talents, quests: the same');
        eq(back.level, 14, 'level 14'); eq(back.gold, 321, 'gold');
        eq(G.cards.length, 1, 'one end card');
        const card = G.cards[0];
        eq(card.deepest, 5, 'deepest 5'); eq(card.best, 5, 'best 5'); assert(card.newBest, 'a new best'); eq(card.cls, 'warden', 'class');
        // the next autosave writes the real hero as it is: the same hero
        G.saveProgress();
        eq(heroView(JSON.parse(st.getItem(CHAR_KEY)).chars.find((c) => c.id === id).state), heroView(orig), 'and saving it again changes nothing that matters');
        eq(SAVE_VERSION, 2, 'SAVE_VERSION unchanged');
        assert(HERO_IO_SOURCE.includes('if (e.descent && !run) return null;'), 'main.js saveState never saves a run hero as a hero');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent save (b): a tab that dies after any write of a whole run never leaves the real hero changed, lost or swapped',
    fn() {
      try {
        const { dump, id } = realHero();
        const origChar = charOf(dump, id);
        const orig = JSON.parse(origChar).state;
        // how many writes a whole run makes
        const st0 = fakeStorage(dump);
        const G0 = game(st0); G0.enter(id);
        const w0 = st0.writes;
        eq(fullRun(G0), 'done', 'the whole run');
        const N = st0.writes - w0;
        assert(N >= 4, `a run writes a few times (${N})`);
        assert(st0.keys.slice(w0).every((k) => k === RUN_KEY || k === CHAR_KEY), 'only the two keys');
        const seen = { none: 0, landing1: 0, landing5: 0 };
        for (let k = 0; k <= N; k++) {
          // the first k writes of the run land, then the tab is gone
          const S2 = fakeStorage(dump, { dieAt: k });
          const G2 = game(S2); G2.enter(id); S2.writes = 0;
          fullRun(G2);
          seen[checkLoad(S2.dump(), id, orig, origChar, `died after write ${k} of ${N}`)]++;
        }
        assert(seen.landing1 > 0 && seen.landing5 > 0 && seen.none > 0, `every outcome is met: ${JSON.stringify(seen)}`);
        // a torn run record (the tab died inside that write): put aside, the run cleanly ended, the hero intact
        let torn = 0;
        for (let k = 1; k <= N; k++) {
          const S3 = fakeStorage(dump, { tearAt: k });
          const G3 = game(S3); G3.enter(id); S3.writes = 0;
          fullRun(G3);
          if (S3.getItem(RUN_KEY + '.bad') != null || (S3.getItem(RUN_KEY) && !S3.getItem(RUN_KEY).endsWith('}'))) torn++;
          const r = checkLoad(S3.dump(), id, orig, origChar, `torn at write ${k}`);
          if (S3.getItem(RUN_KEY) && !S3.getItem(RUN_KEY).endsWith('}')) eq(r, 'none', `torn at ${k}: the run ended`);
        }
        assert(torn > 0, 'some writes were torn');
        // a full device: any one write refused, the page goes on
        for (let k = 1; k <= N; k++) {
          const S4 = fakeStorage(dump, { quotaAt: k });
          const G4 = game(S4); G4.enter(id); S4.writes = 0;
          fullRun(G4);
          const me = G4.me();
          assert(me && !me.descent && !G4.flow.active || G4.flow.active, `full at ${k}: someone plays`);
          if (G4.flow.active) { G4.flow.walkOut(); G4.step(2); }
          checkLoad(S4.dump(), id, orig, origChar, `full at write ${k}`);
        }
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent save (c): a reload mid-floor goes back to the last landing: floor 1 start, or the floor 5 landing',
    fn() {
      try {
        const { dump, id } = realHero();
        const origChar = charOf(dump, id);
        const st = fakeStorage(dump);
        const G = game(st); G.enter(id);
        G.flow.go(); G.step(2);
        G.takeChest(2);
        G.toStair(); G.toStair();
        eq(G.me().descent.floor, 3, 'on floor 3');
        // reload (the tab closes; nothing more runs)
        const G2 = game(fakeStorage(st.dump()));
        const e2 = G2.enter(id);
        assert(G2.flow.active && e2.descent, 'the run resumes');
        eq(parseDescentId(e2.zone).floor, 1, 'back at the start of floor 1');
        eq(e2.level, 1, 'as a fresh level 1 run hero');
        assert(G2.toasts.some((t) => /floor 1/.test(t)), 'told where');
        eq(G2.objs('chest').length, 3, 'the same three chests again');
        // on to the floor 5 landing, then reload there
        G2.takeChest(0);
        const took = G2.me().equip;
        for (let f = 2; f <= 5; f++) G2.toStair();
        G2.bossDown(); G2.clearFloor(); G2.toStair(); G2.step(2);
        const lvl = G2.me().level;
        const G3 = game(fakeStorage(G2.storage.dump()));
        const e3 = G3.enter(id);
        assert(G3.flow.active && parseDescentId(e3.zone).landing, 'back at the floor 5 landing');
        eq(e3.level, lvl, 'the run hero\'s level kept');
        eq(JSON.stringify(Object.keys(e3.equip).sort()), JSON.stringify(Object.keys(took).sort()), 'its gear kept');
        assert(G3.toasts.some((t) => /floor 5 landing/.test(t)), 'told where');
        eq(charOf(G3.storage.dump(), id), origChar, 'the real hero untouched throughout');
        // reload in the middle of floor 5 after stopping and carrying on: still the landing
        G3.flow.stop(); G3.step(1);
        assert(!G3.flow.active && !G3.me().descent, 'stopped: the real hero back');
        const ds = G3.flow.state();
        assert(ds.stopped && ds.stopped.landing === 5, 'the door card offers carry on from the floor 5 landing');
        const G4 = game(fakeStorage(G3.storage.dump()));
        const e4 = G4.enter(id);
        assert(!G4.flow.active && !e4.descent, 'a stopped run does not take over the next load');
        G4.flow.carryOn(); G4.step(2);
        assert(G4.flow.active && parseDescentId(G4.me().zone).landing, 'carry on: the landing');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent save (d): drop-out: tab close, Quit to title, co-op and guest saves, a lost end event leave the real hero intact',
    fn() {
      try {
        const { dump, id } = realHero();
        const origChar = charOf(dump, id);
        const orig = JSON.parse(origChar).state;
        // tab close mid-run: beforeunload and visibilitychange save; nothing reaches the real hero
        const st = fakeStorage(dump);
        const G = game(st); G.enter(id);
        G.flow.go(); G.step(2); G.toStair();
        const runSave = G.io.saveState(G.heroId);
        eq(runSave, null, 'the run hero is never a hero save');
        assert(G.io.saveState(G.heroId, { run: true }), 'only the flow\'s landing copy');
        G.saveProgress(); G.saveProgress();
        const asRun = G.io.saveState(G.heroId, { run: true });
        eq(G.store.update(id, { state: asRun, level: asRun.level }), null, 'any write of hero fields to the locked hero is refused');
        for (const k of HERO_FIELDS) eq(G.store.update(id, { [k]: 1 }), null, `${k} refused`);
        eq(G.store.remove(id), false, 'the hero cannot be deleted while away');
        eq(G.store.importChar({ v: 2, name: 'Rowan', cls: 'warden', look: 0, state: { ...asRun } }, { as: 'replace', id }).ok, false, 'nor replaced from a backup');
        eq(charOf(st.dump(), id), origChar, 'tab close: the real hero untouched');
        eq(checkLoad(st.dump(), id, orig, origChar, 'after the tab closed'), 'landing1', 'the run resumes at floor 1');
        assert(G.store.update(id, { navQuest: null }), 'bookkeeping (the quest arrow) still saves while the hero is away');
        eq(JSON.parse(st.getItem(CHAR_KEY)).chars.find((c) => c.id === id).state.savedAt, orig.savedAt, 'and leaves the hero as it was');
        // Quit to title mid-run, then back in: the run resumes; the store is unlocked while on the title screen
        const S2 = fakeStorage(dump);
        const G2 = game(S2); G2.enter(id);
        G2.flow.go(); G2.step(2);
        G2.quit();
        assert(!G2.store.locked(id), 'unlocked on the title screen');
        eq(G2.w.state.ents.filter((x) => x.kind === 'player').length, 0, 'nobody in the world');
        eq(charOf(S2.dump(), id), origChar, 'Quit to title: untouched');
        const back = G2.enter(id);
        assert(G2.flow.active && back.descent, 'back in: the run resumes');
        G2.flow.walkOut(); G2.step(2);
        eq(heroView(G2.io.saveState(G2.heroId)), heroView(orig), 'the real hero after the quit');
        // co-op: a hero in a group cannot go down (no run record, nothing written)
        const S3 = fakeStorage(dump);
        const G3 = game(S3, { solo: false }); G3.enter(id);
        const w3 = S3.writes;
        G3.flow.go(); G3.step(2);
        assert(!G3.flow.active && !G3.me().descent, 'refused in a group');
        eq(S3.writes, w3, 'nothing written');
        assert(G3.toasts.some((t) => /one hero/.test(t)), 'told why');
        // a lost end event (the run hero died between steps): the flow still ends the run and the real hero comes back
        const S4 = fakeStorage(dump);
        const G4 = game(S4); G4.enter(id);
        G4.flow.go(); G4.step(2);
        G4.w.internals.combat.kill(G4.me(), null);   // outside a step: its events never reach the page
        G4.flow.pump();
        assert(!G4.flow.active && !G4.me().descent, 'ended anyway');
        eq(G4.cards[0] && G4.cards[0].reason, 'fell', 'the end card says fell');
        eq(charOf(S4.dump(), id), origChar, 'untouched');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent save: the run record is its own key, checked on load; a bad one is put aside and the run ends cleanly',
    fn() {
      const st = fakeStorage({ [RUN_KEY]: '{"v":1,"runs":{"1:rowan":{"v":1' });
      const R = createRunStore(st);
      assert(R.bad, 'a torn record is bad');
      assert(st.getItem(RUN_KEY + '.bad'), 'kept aside once');
      eq(Object.keys(R.data.runs).length, 0, 'no runs');
      const good = { v: 1, hid: '1:rowan', charId: 1, name: 'Rowan', cls: 'warden', look: 0, seed: 5, phase: 'live', landing: 1, deepest: 1, hero: null, door: null };
      assert(validRun(good), 'a fresh run is valid');
      assert(!validRun({ ...good, landing: 3 }), 'landings are 1 and 5 only');
      assert(!validRun({ ...good, landing: 5 }), 'a landing 5 run needs its hero');
      assert(!validRun({ ...good, landing: 5, hero: { cls: 'scribe', level: 8, equip: {} } }), 'of the same class');
      assert(!validRun({ ...good, seed: -1 }), 'a seed is a 32-bit number');
      const st2 = fakeStorage({ [RUN_KEY]: JSON.stringify({ v: 1, runs: { '1:rowan': { ...good, landing: 4 }, '2:ash': { ...good, hid: '2:ash' } }, best: {} }) });
      const R2 = createRunStore(st2);
      eq(Object.keys(R2.data.runs).join(), '2:ash', 'a bad run is dropped, a good one kept');
      eq(CHAR_KEY !== RUN_KEY, true, 'never the hero key');
    },
  },
  {
    name: 'descent save: the drop writer is the only way to a locked hero, needs the run\'s token, writes once, and nothing uses it yet',
    fn() {
      const { dump, id } = realHero();
      const st = fakeStorage(dump);
      const store = createCharStore(st);
      const drop = { id: '123456:5:boss', item: 'gear_sword', inst: null };
      eq(writeDeepfound(store, id, null, drop), 'refused', 'no lock, no write');
      const tok = store.lock(id);
      eq(writeDeepfound(store, id, { id, at: 99 }, drop), 'refused', 'a forged token');
      eq(writeDeepfound(store, id, tok, drop), 'written', 'with the token');
      eq(writeDeepfound(store, id, tok, drop), 'already', 'once only');
      const c = JSON.parse(st.getItem(CHAR_KEY)).chars.find((x) => x.id === id);
      eq(c.state.pendingLoot.filter((x) => x.item === 'gear_sword').length, 1, 'one piece waiting');
      store.unlock(id, tok);
      eq(store.locked(id), false, 'unlocked');
      // slice 1: no code imports the drop writer (row 219 piece 1 slice 2 wires it)
      const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
      const users = [];
      const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith('.js') && fs.readFileSync(p, 'utf8').includes('drop_writer')) users.push(path.relative(root, p)); } };
      walk(root);
      eq(users.filter((p) => !p.endsWith('drop_writer.js') && !/descent[\\/]flow\.js$/.test(p) && !/save\.js$/.test(p)).join(), '', 'unused in slice 1');
      const flowSrc = fs.readFileSync(path.join(root, 'descent', 'flow.js'), 'utf8');
      assert(!/import[^\n]*drop_writer/.test(flowSrc), 'the flow does not import it');
    },
  },
];
