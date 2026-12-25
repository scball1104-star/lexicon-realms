// heroes lane, verify fixes (D:/LQOnline/roadmap/notes/verify_heroes.md, the two Medium findings):
// 1. A stale tab (another tab entered its hero since) no longer stays stale for good: once the other tab lets go of the
//    hero (it closed or left the world: store.release, or it has not played the hero for STALE_QUIET_MS), the stale tab
//    takes the hero back at its next save, but only when the stored hero holds no play it lacks, so a newer save is never
//    written over. While it is stale, ui.js draws a line that stays (not one toast), in words that are true either way.
// 2. navigator.storage.persist() is asked at most once a device, never on Firefox (it may prompt there), and ui.js asks
//    only once a hero has 10 minutes of play.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { createCharStore, CHAR_KEY, STALE_QUIET_MS, progressOf, askPersist, _resetPersistAsk, PERSIST_KEY, mayPrompt } from '../../src/ui/save.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
const stateOf = (name, cls, level, extra = {}) => ({ v: 2, name, cls, look: 0, level, xp: level * 10, gold: level * 5, zone: 'willowmere', tx: 3, ty: 4, bag: [], equip: {}, quests: {}, questsDone: [], savedAt: 1000 + level, ...extra });
/** what ui.js saveProgress does: add the tab's play time to the hero in memory, then saveHero's update */
const save = (store, id, level, { secs = 5, extra = {} } = {}) => {
  const c = store.get(id);
  c.played = Math.round(((c.played || 0) + secs) * 10) / 10;
  return store.update(id, { level, xp: level * 10, zone: 'willowmere', zoneName: 'Willowmere', x: 3 + (extra.tx || 0), y: 4, state: stateOf(c.name, c.cls, level, { savedAt: Date.now() + Math.random(), ...extra }) });
};
const levelIn = (storage, name) => { const c = JSON.parse(storage.getItem(CHAR_KEY)).chars.find((o) => o.name === name); return c ? c.state && c.state.level : null; };
const clock = (t0 = 1e6) => { const k = { t: t0, now: () => k.t }; return k; };

export const tests = [
  {
    name: 'heroes fix 1: the other tab closes (release): the stale tab takes the hero back at its next save and says so',
    fn() {
      const st = mem(), k = clock(), resumed = [], conflicted = [];
      const A = createCharStore(st, { now: k.now, onResume: (id, c) => resumed.push(c.name), onConflict: (id, c) => conflicted.push(c.name) });
      const id = A.add({ name: 'Jordan', cls: 'mender', look: 0 }).char.id;
      A.touch(id); assert(save(A, id, 5), 'A saves');
      const B = createCharStore(st, { now: k.now });       // a second tab opened by accident: enters Jordan, stands still
      B.touch(id); assert(save(B, id, 5, { extra: { tx: 2 } }), 'B saves (it walked two steps, no play)');
      eq(save(A, id, 6), null, 'A is stale: its save is refused');
      assert(A.conflicted(id), 'A knows'); eq(conflicted.join(), 'Jordan');
      eq(levelIn(st, 'Jordan'), 5);
      assert(B.release(id), 'B closes: its stamp comes off');
      assert(!JSON.parse(st.getItem(CHAR_KEY)).chars[0].ws, 'no stamp on the stored hero');
      assert(save(A, id, 6), 'A saves again at once (no wait after a release)');
      eq(levelIn(st, 'Jordan'), 6, 'A\'s level 6 is stored');
      assert(!A.conflicted(id), 'A is no longer stale'); eq(resumed.join(), 'Jordan', 'one notice');
      assert(save(A, id, 7), 'and keeps saving'); eq(levelIn(st, 'Jordan'), 7);
      eq(save(B, id, 5), null, 'B (if it were still open) is the stale one now');
      eq(B.release(id), false, 'a tab that does not own the hero cannot take the stamp off');
      // a closing page saves once more after pagehide (visibilitychange comes later): that save must not take the hero back
      const st2 = mem(), C = createCharStore(st2, { now: k.now });
      const id2 = C.add({ name: 'Ivy', cls: 'scribe', look: 0 }).char.id;
      C.touch(id2); save(C, id2, 2);
      assert(C.release(id2), 'pagehide');
      eq(save(C, id2, 2), null, 'the save from visibilitychange after pagehide is refused');
      assert(!JSON.parse(st2.getItem(CHAR_KEY)).chars[0].ws, 'and the stamp stays off');
      k.t += STALE_QUIET_MS * 3; eq(save(C, id2, 2), null, 'it never takes it back by itself');
      assert(C.reclaim(id2), 'pageshow from the back-forward cache');
      assert(save(C, id2, 3), 'then it saves again (no newer play stored)'); eq(levelIn(st2, 'Ivy'), 3);
      C.release(id2); C.touch(id2); assert(save(C, id2, 4), 'entering the hero again also ends the let-go');
    },
  },
  {
    name: 'heroes fix 1: the other tab is still open but not played (background, or closed with no word): back after the quiet time',
    fn() {
      const st = mem(), k = clock(), resumed = [];
      const A = createCharStore(st, { now: k.now, onResume: (id, c) => resumed.push(c.name) });
      const id = A.add({ name: 'Ada', cls: 'warden', look: 0 }).char.id;
      A.touch(id); save(A, id, 3);
      const B = createCharStore(st, { now: k.now });
      B.touch(id); save(B, id, 3);
      // B is played (its played time grows every save): A never takes it while B plays
      for (let i = 0; i < 10; i++) { k.t += 5000; save(B, id, 3); eq(save(A, id, 4), null, `B is played: A waits (${i})`); }
      // B goes to the background: its played time stands still, it may still write (savedAt only)
      const playedB = B.get(id).played;
      for (let s = 0; s < STALE_QUIET_MS - 5000; s += 5000) {
        k.t += 5000; B.update(id, { level: 3, xp: 30, state: { ...B.get(id).state, savedAt: k.t } }); B.get(id).played = playedB;
        eq(save(A, id, 4), null, `under the quiet time: A still waits (${s})`);
      }
      eq(levelIn(st, 'Ada'), 3);
      k.t += 5000; k.t += 1000;
      assert(save(A, id, 4), 'past the quiet time: A takes Ada back'); eq(levelIn(st, 'Ada'), 4); eq(resumed.join(), 'Ada');
      // A's own play time on the copy in memory does not keep it waiting (read from the list as stored)
      const st2 = mem(), k2 = clock();
      const A2 = createCharStore(st2, { now: k2.now });
      const id2 = A2.add({ name: 'Cara', cls: 'scribe', look: 0 }).char.id;
      A2.touch(id2); save(A2, id2, 2);
      const B2 = createCharStore(st2, { now: k2.now }); B2.touch(id2); save(B2, id2, 2);   // then B2 is closed with no word (a crash)
      let back = false;
      for (let s = 0; s <= STALE_QUIET_MS + 10000 && !back; s += 5000) { k2.t += 5000; back = !!save(A2, id2, 3, { secs: 5 }); }
      assert(back, 'A2 takes Cara back once B2 has been quiet long enough, though A2 keeps playing');
      eq(levelIn(st2, 'Cara'), 3);
    },
  },
  {
    name: 'heroes fix 1: the other tab PLAYED the hero (new XP, gold, a level): the stale tab never writes over it, even after it closes',
    fn() {
      const st = mem(), k = clock();
      const A = createCharStore(st, { now: k.now });
      const id = A.add({ name: 'Rowan', cls: 'inkblade', look: 0 }).char.id;
      A.touch(id); save(A, id, 10);
      const B = createCharStore(st, { now: k.now });
      B.touch(id); save(B, id, 10, { extra: { gold: 999 } });   // B picked up gold
      B.release(id);
      for (let i = 0; i < 12; i++) { k.t += 5000; eq(save(A, id, 11), null, `A never writes over B's gold (${i})`); }
      eq(JSON.parse(st.getItem(CHAR_KEY)).chars[0].state.gold, 999, 'B\'s gold is kept');
      assert(A.conflicted(id), 'A stays stale (the line stays up)');
      // B2 levelled: same
      const B2 = createCharStore(st, { now: k.now }); B2.touch(id); save(B2, id, 12); B2.release(id);
      k.t += 60000;
      eq(save(A, id, 11), null, 'a newer level is never written over'); eq(levelIn(st, 'Rowan'), 12);
      // picking the hero on Heroes again in A loads the newest save, and A owns it
      A.sync(); A.touch(id); eq(A.get(id).state.level, 12); assert(save(A, id, 13)); eq(levelIn(st, 'Rowan'), 13);
    },
  },
  {
    name: 'heroes fix 1: progressOf is the play only: not where the hero stands, health, cooldowns, buffs, rest XP, a lamp\'s hold or the time',
    fn() {
      const c = { id: 1, name: 'Ada', cls: 'warden', level: 4, xp: 40, played: 10, ws: 'x.1', zone: 'a', x: 1, y: 2,
        state: stateOf('Ada', 'warden', 4, { hp: 30, res: { kind: 'rage', cur: 3 }, cdLeft: { a: 2 }, auras: [{ id: 'b' }], rest: { xp: 5 }, lamps: { lampfall: { l1: 189 } } }) };
      const loose = { ...c, played: 99, ws: 'y.7', zone: 'b', x: 9, y: 9,
        state: { ...c.state, savedAt: 5, zone: 'b', tx: 9, ty: 9, hp: 1, res: null, cdLeft: {}, auras: [], rest: { xp: 9 }, lamps: { lampfall: { l1: 185 } } } };
      eq(progressOf(loose), progressOf(c), 'the same play');
      for (const [k, v] of [['xp', 41], ['level', 5], ['gold', 21], ['bag', [{ id: 'x' }]], ['questsDone', ['q1']], ['build', { r: 1 }]]) {
        const d = k === 'level' || k === 'xp' ? { ...c, [k]: v } : { ...c, state: { ...c.state, [k]: v } };
        assert(progressOf(d) !== progressOf(c), `${k} is play`);
      }
    },
  },
  {
    name: 'heroes fix 1: ui.js keeps a line up while stale (true whether the other tab is open or closed), lets go on close and log-out',
    fn() {
      const ui = fs.readFileSync(path.join(ROOT, 'src/ui/ui.js'), 'utf8');
      assert(!ui.includes('Play on there'), 'the old toast (wrong once the other tab is gone) is gone');
      const m = ui.match(/const staleLine = \(name\) => `([^`]*)`/);
      assert(m, 'staleLine');
      const line = m[1].replace(/\$\{name\}/g, 'Jordan');
      eq(line, 'This tab is not saving Jordan: Jordan was opened in another tab. Pick Jordan on Heroes to play here.');
      assert(!/\bis open in\b|\bstill open\b|\bclosed\b/.test(line), 'says nothing about whether the other tab is still open');
      assert(/st\.mode === 'game' && st\.charId != null && store\.conflicted\(st\.charId\)/.test(ui), 'drawn every frame while stale');
      assert(/addEventListener\('pagehide', \(\) => \{ if \(st\.charId != null\) store\.release\(st\.charId\); \}\)/.test(ui), 'a closing tab lets go');
      assert(/addEventListener\('pageshow', \(ev\) => \{ if \(ev\.persisted && st\.charId != null\) store\.reclaim\(st\.charId\); \}\)/.test(ui), 'back from the cache: may take it back');
      assert(/logout\(\) \{\s*saveProgress\(\);\s*if \(st\.charId != null\) store\.release\(st\.charId\);/.test(ui), 'log-out saves, then lets go');
      assert(ui.includes('onResume: (id, c) => toast(`This tab is saving ${c.name} again.`, 5)'), 'a notice when it is back');
      assert(!ui.includes('\u2014'), 'no em dash');
    },
  },
  {
    name: 'heroes fix 2: storage persist: once a device (even if the ask throws), never on Firefox, never throws; ui.js after 10 minutes',
    async fn() {
      const nav = (ua, counter, opts = {}) => ({ userAgent: ua, storage: { persisted: async () => !!opts.kept, persist: async () => { counter.n++; if (opts.throws) throw new Error('no'); return true; } } });
      const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
      const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
      const FXIOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15';
      const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
      assert(mayPrompt({ userAgent: FIREFOX }) && mayPrompt({ userAgent: FXIOS }) && !mayPrompt({ userAgent: CHROME }) && !mayPrompt({ userAgent: SAFARI }), 'Firefox told apart');
      const n = { n: 0 }, st = mem();
      _resetPersistAsk(); eq(await askPersist(nav(FIREFOX, n), st), null, 'Firefox: not asked'); eq(n.n, 0); eq(st.getItem(PERSIST_KEY), null, 'and not marked');
      _resetPersistAsk(); eq(await askPersist(nav(CHROME, n), st, 123), true, 'Chrome: asked'); eq(n.n, 1); eq(st.getItem(PERSIST_KEY), '123', 'marked');
      for (let page = 0; page < 5; page++) { _resetPersistAsk(); eq(await askPersist(nav(CHROME, n), st), null, `a later page on this device: not asked (${page})`); }
      eq(n.n, 1, 'one ask on this device in all');
      const st2 = mem(), n2 = { n: 0 };
      _resetPersistAsk(); eq(await askPersist(nav(SAFARI, n2, { throws: true }), st2), false, 'a throw is a no'); eq(n2.n, 1);
      _resetPersistAsk(); eq(await askPersist(nav(SAFARI, n2), st2), null, 'and it counts as the one ask'); eq(n2.n, 1);
      const st3 = mem(), n3 = { n: 0 };
      _resetPersistAsk(); eq(await askPersist(nav(CHROME, n3, { kept: true }), st3), true, 'already kept: true, persist not called'); eq(n3.n, 0);
      const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
      _resetPersistAsk(); eq(await askPersist(nav(CHROME, n3), broken), null, 'storage blocked: not asked (it could not be marked)'); eq(n3.n, 0);
      _resetPersistAsk();
      const ui = fs.readFileSync(path.join(ROOT, 'src/ui/ui.js'), 'utf8');
      assert(ui.includes('if ((c.played || 0) >= 600) askPersist(undefined, storage);'), 'ui.js: asked on entering a hero with 10 minutes of play, once a device');
      eq((ui.match(/askPersist\(/g) || []).length, 1, 'the one call');
    },
  },
];
