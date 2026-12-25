// descentfix2 (BACKLOG 219, the fix pass after the second Long Descent verify, notes/verify_descent2.md):
//   1. F-new: the account's titles are never mirrored into a hero with a stored live run (right after a reload, before the
//      run hero is back and the lock is taken again), the same way a hero locked in memory is skipped;
//   2. O-B: a write that changes what a hero is (update() with any HERO_FIELDS key: its state, its level, ...) is refused for
//      a hero with a stored live run, not only once it is locked in memory; bookkeeping still saves;
//   and what 2 needs so a hero never silently loses its play: a hero entered at home while its run is stored live (the door
//   shut, no ?descent=1; in a group; in a friend's game) has its run put to wait at its landing (as Stop leaves it), so the
//   store lets it save again, and Carry on takes the run back;
//   3. the landing card's middle button label fits on a phone held upright (src/ui/descent_ui.js).
// The game's own code runs here: createCharStore, the run flow, main.js specFor/saveState (through the descent harness).
import { assert, eq } from './_helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAR_KEY, HERO_FIELDS } from '../../src/ui/save.js';
import { RUN_KEY, hidOf, storedLiveRun } from '../../src/descent/run_store.js';
import { cleanup, fakeStorage, game, realHero, charOf } from './_descent_harness.mjs';
import { createDescentUI } from '../../src/ui/descent_ui.js';
import { tomeLayout } from '../../src/ui/tome/layout.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { layoutFor } from '../../src/render/camera.js';
import { BitmapFont } from '../../src/core/font.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** A run going, then the tab closes: the storage as the next page load finds it. */
function liveRunDump() {
  const { dump, id } = realHero();
  const st = fakeStorage(dump);
  const G = game(st);
  G.enter(id);
  G.flow.go(); G.step(2);
  assert(G.flow.active, 'the run is live');
  return { dump: st.dump(), id };
}
/** A second hero, played and saved on page `G` (the hero with the run is NOT entered). Returns its id. */
function otherHero(G, name = 'Brin') {
  const r = G.store.add({ name, cls: 'scribe', look: 1 });
  assert(r.ok, 'second hero made');
  G.enter(r.char.id);
  assert(!G.flow.active, 'the second hero plays as itself');
  G.step(3); G.saveProgress();
  return r.char.id;
}
/** Hero `id` earns title `t` and it is saved (ui.saveHero -> store.update with its state). */
function earn(G, id, t = 'of_the_margin') {
  const s = JSON.parse(JSON.stringify(G.store.get(id).state));
  s.titles = [...(s.titles || []), t];
  return G.store.update(id, { state: s });
}
const fontOf = (f) => new BitmapFont(JSON.parse(fs.readFileSync(path.join(here, '../../assets/ui', f), 'utf8')));
/** gfx.js's text half with the real font metrics (as descentfix1.test.mjs): what descent_ui.js measures and clips with. */
function fakeG(big, drawn) {
  const font = fontOf('font.json'), large = fontOf('font_large.json');
  const useL = (flag) => flag !== 'small' && (!!flag || big);
  return {
    big, get lh() { return big ? 16 : 11; }, ls: (n) => (big ? n + 5 : n), mid: (n) => (big ? n + 2 : n),
    textW: (s, l = false) => (useL(l) ? large : font).measure(s),
    wrap: (s, w, l = false) => (useL(l) ? large : font).wrap(s, w),
    clip(s, w, l = false) { const f = useL(l) ? large : font; if (f.measure(s) <= w) return s; let t = s; while (t.length > 1 && f.measure(t + '..') > w) t = t.slice(0, -1); return t.trimEnd() + '..'; },
    window() {}, text(ctx, s) { drawn.push(s); return 0; }, scrim() {}, rect() {},
  };
}
function layoutAt(w, h, dpr, touch, style) {
  const lay = layoutFor(w * dpr, h * dpr, 1, { touch, hud: 'big', dpr, fill: !touch });
  const cph = lay.base / dpr;
  const o = { touch, W: lay.hudW, H: lay.hudH, minHit: touch ? hitPx(cph) : 15 };
  return style === 'tome' ? tomeLayout({ ...o, cssPerHud: cph }) : hudLayout(o);
}
const runOf = (st, dump, id) => JSON.parse(st.getItem(RUN_KEY)).runs[hidOf(JSON.parse(charOf(dump, id)))];

export const tests = [
  {
    name: 'descentfix2 titles: after a reload, a title earned by another hero is not mirrored into a hero with a stored live run (save, restore as new); it is once the run is over',
    fn() {
      try {
        const { dump, id } = liveRunDump();
        const before = charOf(dump, id);
        const st = fakeStorage(dump);
        const G = game(st);
        assert(!G.store.locked(id) && storedLiveRun(st, G.store.get(id)), 'the gap: no lock in memory, a live run in storage');
        const b = otherHero(G);
        G.quit();
        // B earns a title and is saved: the account's titles are mirrored on that save
        assert(earn(G, b), 'B saves');
        assert(G.store.get(b).state.titles.includes('of_the_margin'), 'B has its title');
        eq(charOf(st.dump(), id), before, 'the hero away in the Descent is byte-identical after a title save of another hero');
        // a hero restored as new also mirrors the account's titles
        const copy = JSON.parse(charOf(st.dump(), b));
        assert(G.store.importChar(copy, { as: 'new', name: 'Brinna' }).ok, 'a restored copy');
        eq(charOf(st.dump(), id), before, 'and after a restore as a new hero');
        // the control: once the run is over, the same hero takes the account's titles on the next mirror
        G.enter(id);
        assert(G.flow.active, 'the run resumes');
        G.flow.walkOut(); G.step(2);
        assert(!G.flow.active && !storedLiveRun(st, G.store.get(id)), 'the run is over');
        G.quit();
        assert(earn(G, b, 'of_the_margin'), 'B saves again');
        assert((JSON.parse(charOf(st.dump(), id)).state.titles || []).includes('of_the_margin'), 'the control: now the hero is given the account\'s titles');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descentfix2 store: after a reload, update() refuses every hero field (state, level, ...) for a hero with a stored live run, bookkeeping still saves, and the hero saves again once the run is over',
    fn() {
      try {
        const { dump, id } = liveRunDump();
        const before = charOf(dump, id);
        const st = fakeStorage(dump);
        const G = game(st);
        assert(!G.store.locked(id) && storedLiveRun(st, G.store.get(id)), 'the gap: no lock in memory, a live run in storage');
        const c = G.store.get(id);
        eq(G.store.update(id, { state: { ...c.state, gold: 7 } }), null, 'a state write is refused');
        eq(G.store.update(id, { level: 77 }), null, 'a level write is refused');
        for (const k of HERO_FIELDS) eq(G.store.update(id, { [k]: 1 }), null, `${k} refused`);
        eq(charOf(st.dump(), id), before, 'the stored hero is byte-identical');
        eq(G.store.get(id).level, JSON.parse(before).level, 'and the hero in memory too');
        assert(G.store.update(id, { navQuest: null }), 'bookkeeping (the quest arrow) still saves');
        eq(JSON.stringify(JSON.parse(charOf(st.dump(), id)).state), JSON.stringify(JSON.parse(before).state), 'and leaves the hero as it was');
        // another hero is not held back
        const b = otherHero(G);
        assert(G.store.update(b, { level: 9 }), 'a hero with no run saves');
        G.quit();
        // enter, the run resumes (the store's own lock), walk out: the hero saves again
        G.enter(id);
        assert(G.flow.active, 'the run resumes');
        G.flow.walkOut(); G.step(2);
        assert(!G.flow.active && !storedLiveRun(st, G.store.get(id)), 'the run is over');
        G.saveProgress();
        assert(G.store.update(id, { level: JSON.parse(before).level }), 'the hero saves again');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descentfix2 store: a stored run the flow would drop as unreadable (validRun fails) holds no hero back',
    fn() {
      try {
        const { dump, id } = liveRunDump();
        const o = JSON.parse(dump[RUN_KEY]);
        const k = hidOf(JSON.parse(charOf(dump, id)));
        o.runs[k] = { ...o.runs[k], seed: -5 };   // not a run validRun accepts: loadRuns drops it, the flow sees no run
        const st = fakeStorage({ ...dump, [RUN_KEY]: JSON.stringify(o) });
        const G = game(st);
        eq(G.flow.runs.get(k), null, 'the flow sees no run');
        eq(storedLiveRun(st, G.store.get(id)), null, 'so the store holds nothing back either');
        assert(G.store.update(id, { level: JSON.parse(charOf(dump, id)).level }), 'the hero saves');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descentfix2 park: a hero entered with its run stored live and the door shut (no ?descent=1) has the run wait at its landing, saves its play, and Carry on takes the run back',
    fn() {
      try {
        const { dump, id } = liveRunDump();
        const st = fakeStorage(dump);
        const G = game(st);
        // main.js enterWorld with the flag off: no boot, the flow parks quietly
        G.charId = id; G.heroId = G.w.addPlayer(G.io.specFor(G.store.get(id))); G.flow.park({ quiet: true }); G.flow.pump(); G.step(1);
        assert(!G.flow.active && !G.me().descent, 'the real hero plays');
        eq(runOf(st, dump, id).phase, 'paused', 'the run waits');
        eq(G.toasts.length, 0, 'nothing is said with the door shut');
        assert(!storedLiveRun(st, G.store.get(id)), 'the hero is no longer away');
        G.me().gold = 999; G.saveProgress();
        eq(JSON.parse(charOf(st.dump(), id)).state.gold, 999, 'its play is saved');
        G.quit();
        // the door open again: Carry on takes the run back at its landing
        const st2 = fakeStorage(st.dump());
        const G2 = game(st2);
        G2.enter(id);
        assert(!G2.flow.active, 'a waiting run does not resume by itself');
        eq(G2.flow.state().stopped && G2.flow.state().stopped.landing, 1, 'the door card offers Carry on from its landing');
        G2.flow.carryOn(); G2.step(2);
        assert(G2.flow.active && G2.me().descent, 'Carry on: the run goes on');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descentfix2 park: in a group a stored live run does not resume; it waits at its landing, the player is told, and the hero saves',
    fn() {
      try {
        const { dump, id } = liveRunDump();
        const st = fakeStorage(dump);
        const G = game(st, { solo: false });
        G.enter(id);
        assert(!G.flow.active && !G.me().descent, 'no run in a group');
        eq(runOf(st, dump, id).phase, 'paused', 'the run waits');
        assert(G.toasts.some((t) => /waits/.test(t)), `the player is told (${G.toasts.join(' | ')})`);
        G.me().gold = 555; G.saveProgress();
        eq(JSON.parse(charOf(st.dump(), id)).state.gold, 555, 'its play is saved');
        // park leaves another hero's run (or none) alone
        const st2 = fakeStorage(dump);
        const G2 = game(st2);
        const b = otherHero(G2);
        G2.flow.park(); G2.flow.pump();
        eq(G2.charId, b, 'B is the hero in play');
        eq(runOf(st2, dump, id).phase, 'live', 'the other hero\'s run is untouched');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descentfix2 wiring: main.js parks a stored run for a hero entered with the door shut or in a friend\'s game, and boots it with the door open',
    fn() {
      const src = fs.readFileSync(path.join(here, '../../src/main.js'), 'utf8');
      const ew = src.slice(src.indexOf('enterWorld: (c) => {'), src.indexOf('reloadShared:'));
      assert(/if \(gid != null\) \{ if \(descent\) descent\.park\(\{ quiet: !descentOn \}\);/.test(ew), 'a guest hero: its run waits');
      assert(/if \(descent\) \{ if \(descentOn\) descent\.boot\(\); else descent\.park\(\{ quiet: true \}\); \}/.test(ew), 'the door shut: the run waits; open: it resumes');
    },
  },
  {
    name: 'descentfix2 label: every button on the landing, door and end cards shows its whole label (no "Stop for.."), on phones upright and on their side and on a PC in both text sizes; the card stays on the screen',
    fn() {
      const SIZES = [['667x375 @1', 667, 375, 1, true], ['667x375 @2', 667, 375, 2, true], ['667x375 @3', 667, 375, 3, true],
        ['375x667 @2', 375, 667, 2, true], ['375x667 @3', 375, 667, 3, true], ['390x844 @3', 390, 844, 3, true], ['360x640 @2', 360, 640, 2, true],
        ['PC 1600x900', 1600, 900, 1, false], ['PC 1280x720', 1280, 720, 1, false]];
      const end = { reason: 'out', floor: 5, deepest: 5, best: 5, newBest: true, cls: 'warden', name: 'Rowan', deep: [], keeps: 0 };
      let seen = 0;
      for (const [tag, w, h, dpr, touch] of SIZES) {
        for (const style of ['tome', 'classic']) {
          for (const big of touch ? [false] : [false, true]) {
            const L = layoutAt(w, h, dpr, touch, style);
            const cases = {
              'landing, stair open': { hud: { descent: { floor: 5, keeps: [], landing: true, stair: { open: true, id: 4 } } } },
              'landing, stair shut': { hud: { descent: { floor: 5, keeps: [], landing: true } } },
              'door, a stopped run': { door: true, state: { stopped: { landing: 5, deepest: 7, carry: 0 }, carryMax: 2 } },
              end: { card: end },
            };
            for (const [k, c] of Object.entries(cases)) {
              const drawn = [];
              const g = fakeG(big, drawn);
              const DU = createDescentUI({ g, send() {}, toast() {} });
              const D = { zone: 'world', x: 34, y: 109 };
              DU.setHooks({ on: () => true, door: D, tiles: 2, state: () => c.state || { carryMax: 2 }, go() {}, carryOn() {}, stop() {}, walkOut() {}, card: () => c.card || null, clearCard() {}, active: () => false });
              if (c.door) DU.S.open = true;
              const me = { id: 1, zone: c.door ? 'world' : 'dsc_x', x: c.door ? D.x * 16 + 8 : 100, y: c.door ? D.y * 16 + 15 : 100, cls: 'warden', inCombat: false, dead: false };
              const regions = [];
              DU.draw(null, L, regions, c.hud || null, me, false, 1, 0);
              const where = `${tag} ${style}${big ? ' large' : ''} ${k}`;
              const win = regions.find((r) => r.id === 'descent');
              assert(win, `${where}: the card`);
              assert(win.rect.y >= 0 && win.rect.y + win.rect.h <= L.H && win.rect.x >= 0 && win.rect.x + win.rect.w <= L.W, `${where}: the card on the screen ${JSON.stringify(win.rect)}`);
              const btns = regions.filter((r) => String(r.label || '').startsWith('descent:'));
              assert(btns.length >= (k === 'end' ? 1 : 2), `${where}: its buttons`);
              for (const b of btns) {
                const label = b.label.slice('descent:'.length);
                assert(g.textW(label) <= b.rect.w - 6, `${where}: "${label}" fits its button (${g.textW(label)} in ${b.rect.w - 6})`);
                assert(drawn.includes(label), `${where}: "${label}" drawn whole`);
                assert(b.rect.y + b.rect.h <= win.rect.y + win.rect.h, `${where}: "${label}" inside the card`);
                seen++;
              }
              for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
                const a = btns[i].rect, o = btns[j].rect;
                assert(!(a.x < o.x + o.w && o.x < a.x + a.w && a.y < o.y + o.h && o.y < a.y + a.h), `${where}: buttons do not overlap`);
              }
              // in rows: a short last row sits under the last column, clear of the card's lower left corner (a phone's menu
              // button is drawn over a centred card there)
              const ys = [...new Set(btns.map((b) => b.rect.y))].sort((a, b) => a - b);
              if (ys.length > 1) {
                const first = btns.filter((b) => b.rect.y === ys[0]), last = btns.filter((b) => b.rect.y === ys[ys.length - 1]);
                if (last.length < first.length) assert(Math.min(...last.map((b) => b.rect.x)) > Math.min(...first.map((b) => b.rect.x)), `${where}: the short last row is to the right`);
                for (const b of btns) eq(b.rect.w, first[0].rect.w, `${where}: one grid (${b.label})`);
              }
              if (k === 'landing, stair open') assert(btns.some((b) => b.label === 'descent:Stop for now'), `${where}: the label is still "Stop for now"`);
            }
          }
        }
      }
      assert(seen > 100, `buttons checked (${seen})`);
    },
  },
];
