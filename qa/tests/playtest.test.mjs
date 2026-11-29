// Scott's playtest card (playtest lane 2026-11-28, src/ui/playtest.js): the play clock (20 min of real play, never the
// title, a watcher, a hidden tab or idle time; never in or right after combat; once a session), the storage (its own
// key, never the hero save), the copied text, the card and notes layouts at desktop and phone sizes in both text sizes
// (inside the window, nothing overlapping, phone targets 44 css px high), the Options title bar with the new button,
// and no network calls in the module.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { createPlayClock, cleanCard, loadCards, addCard, notesText, whenText, cardLayout, notesLayout, linesFor, createPlaytest,
  PLAYTEST_KEY, OFFER_MIN, IDLE_MS, CALM_MS, MAX_CARDS, LINE_MAX, QUESTIONS, WORDS } from '../../src/ui/playtest.js';
import { CHAR_KEY, SAVE_VERSION, createCharStore } from '../../src/ui/save.js';
import { BitmapFont } from '../../src/core/font.js';
import { createGfx } from '../../src/ui/gfx.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { DEFAULT_OPTIONS } from '../../src/ui/save.js';
import { drawOptions } from '../../src/ui/menus.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIN = 60000;
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (r, R) => r.x >= R.x && r.y >= R.y && r.x + r.w <= R.x + R.w && r.y + r.h <= R.y + R.h;
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}
/** Runs the clock frame by frame (16 ms) for `ms`, with input every `inputEvery` ms (null: no input). */
function run(c, t0, ms, flags, inputEvery = 10000) {
  let t = t0, offers = 0;
  for (; t < t0 + ms; t += 16) {
    if (inputEvery != null && (t - t0) % inputEvery < 16) c.input(t);
    if (c.tick(t, flags)) { offers++; c.markOffered(); }
  }
  return { t, offers };
}

const SIZES = [
  { name: 'desktop 1600x900', vw: 1600, vh: 900, touch: false },
  { name: 'desktop 1280x720', vw: 1280, vh: 720, touch: false },
  { name: 'phone 844x390', vw: 844, vh: 390, touch: true },
  { name: 'phone 667x375', vw: 667, vh: 375, touch: true },
];

export const tests = [
  {
    name: 'playtest clock: counts only real play; offers once after 20 min and 5 s out of combat',
    fn() {
      const c = createPlayClock();
      let r = run(c, 1000, 30 * MIN, { playing: false });                 // the title (or a watcher): nothing counts
      eq(c.playedMs, 0, 'title time'); eq(r.offers, 0);
      r = run(c, r.t, 19 * MIN, { playing: true });
      assert(c.minutes === 19 || c.minutes === 18, `19 min played (${c.minutes})`); eq(r.offers, 0, 'not before 20 min');
      r = run(c, r.t, 2 * MIN, { playing: true, inCombat: true });         // a fight past the 20 minutes: never offered in it
      assert(c.minutes >= 20, 'combat is play time'); eq(r.offers, 0, 'not in combat');
      let t = r.t, at = null;
      for (let k = 0; k < 10 * 60; k++, t += 16) { c.input(t); if (c.tick(t, { playing: true }) && at == null) at = t; }
      assert(at != null, 'offered after the fight');
      assert(at - r.t >= CALM_MS - 16 && at - r.t <= CALM_MS + 32, `about ${CALM_MS} ms after the fight (${at - r.t})`);
      c.markOffered();
      r = run(c, t, 60 * MIN, { playing: true });
      eq(r.offers, 0, 'once a session');
      eq(OFFER_MIN, 20);
    },
  },
  {
    name: 'playtest clock: idle, a hidden tab and a stalled frame add nothing; busy windows hold the offer',
    fn() {
      const c = createPlayClock();
      c.tick(0, { playing: true });
      c.tick(10 * MIN, { playing: true });                                  // a hidden tab: rAF stops, the next frame is 10 min on
      assert(c.playedMs <= 1000, `one capped step (${c.playedMs})`);
      const before = c.playedMs;
      run(c, 10 * MIN + 16, 30 * MIN, { playing: true }, null);              // no input at all: counts only until IDLE_MS
      assert(c.playedMs - before <= IDLE_MS + 1000, `idle stops the clock (${Math.round((c.playedMs - before) / 1000)} s)`);
      eq(c.offered, false);
      const d = createPlayClock();
      d.addPlayed(25 * MIN);
      let r = run(d, 0, 2 * MIN, { playing: true, busy: true });
      eq(r.offers, 0, 'a window open: wait');
      r = run(d, r.t, 10000, { playing: true });
      eq(r.offers, 1, 'offered when the window closes');
      // dismissed early (Not now): never offered this session
      const e = createPlayClock();
      e.markOffered(); e.addPlayed(40 * MIN);
      eq(run(e, 0, MIN, { playing: true }).offers, 0, 'after Not now');
    },
  },
  {
    name: 'playtest co-op: a watcher (no own hero) never gets the card; a watcher who then plays 20 min does',
    fn() {
      const c = createPlayClock();
      let r = run(c, 0, 45 * MIN, { playing: false });
      eq(r.offers, 0, 'watching 45 min'); eq(c.playedMs, 0);
      r = run(c, r.t, 20 * MIN + 10000, { playing: true });
      eq(r.offers, 1, 'played 20 min of their own');
    },
  },
  {
    name: 'playtest storage: its own key, never the hero save; clean values; caps; bad data and a refused write',
    fn() {
      const s = fakeStorage();
      const heroes = createCharStore(s);
      const h = heroes.create ? heroes.create({ name: 'Wren', cls: 'warden' }) : null;
      const heroBefore = s.getItem(CHAR_KEY);
      eq(SAVE_VERSION, 2, 'SAVE_VERSION not bumped');
      assert(PLAYTEST_KEY !== CHAR_KEY && PLAYTEST_KEY.startsWith('lexicon_realms.'), 'own key');
      let res = addCard(s, { at: 1, min: 23.7, level: 12, cls: 'Warden', zone: 'Willowmere', fun: 4, clarity: '3', looks: 9, speed: 0, line: '  The bridge\nquest   was confusing. ' });
      eq(res.ok, true);
      eq(s.getItem(CHAR_KEY), heroBefore, 'the hero save untouched');
      if (h) assert(!String(heroBefore || '').includes('fun'), 'no card inside the hero save');
      const [c] = loadCards(s);
      eq(c.min, 23); eq(c.fun, 4); eq(c.clarity, 3); eq(c.looks, null, 'out of range'); eq(c.speed, null);
      eq(c.line, 'The bridge quest was confusing.', 'one line');
      eq(addCard(s, { at: 2, fun: null, line: '   ' }).ok, false, 'nothing answered');
      eq(addCard(s, { at: 2, line: 'x'.repeat(500) }).cards.slice(-1)[0].line.length, LINE_MAX);
      for (let i = 0; i < MAX_CARDS + 5; i++) addCard(s, { at: 100 + i, fun: 5 });
      eq(loadCards(s).length, MAX_CARDS, 'capped'); eq(loadCards(s)[MAX_CARDS - 1].at, 100 + MAX_CARDS + 4, 'newest kept');
      eq(loadCards(fakeStorage({ [PLAYTEST_KEY]: '{not json' })).length, 0, 'bad JSON');
      eq(loadCards(fakeStorage({ [PLAYTEST_KEY]: '[{"fun":2},null,3]' })).length, 1, 'old array form, junk dropped');
      eq(loadCards(null).length, 0, 'no storage');
      const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } };
      const bad = addCard(full, { fun: 3 });
      eq(bad.ok, false); eq(bad.why, 'storage');
      eq(cleanCard({ fun: 2.6 }).fun, 3, 'rounded');
    },
  },
  {
    name: 'playtest copy text: date, minutes, level, class, zone, the four ratings and the line, oldest first',
    fn() {
      const at1 = Date.UTC(2026, 10, 28, 23, 42), at2 = Date.UTC(2026, 10, 29, 1, 5);
      const txt = notesText([
        { at: at1, min: 24, level: 12, cls: 'Warden', zone: 'Willowmere', fun: 4, clarity: 3, looks: 5, speed: 2, line: 'The bridge quest was confusing.' },
        { at: at2, min: 61, level: 13, cls: 'Warden', zone: 'Lantern Valley', fun: 5, clarity: null, looks: 4, speed: 3, line: '' },
      ]);
      const want = [
        'Lexicon Realms playtest notes (2)',
        '',
        `1. ${whenText(at1)}, 24 min played, level 12 Warden, Willowmere`,
        '   Fun 4, Clarity 3, Looks 5, Speed 2',
        '   "The bridge quest was confusing."',
        `2. ${whenText(at2)}, 61 min played, level 13 Warden, Lantern Valley`,
        '   Fun 5, Clarity -, Looks 4, Speed 3',
      ].join('\n');
      eq(txt, want, 'copy text');
      assert(/^[A-Z][a-z]{2} \d{1,2}, 2026, \d{1,2}:\d{2} [AP]M$/.test(whenText(at1)), `date shape ${whenText(at1)}`);
      eq(notesText([]), 'Lexicon Realms playtest notes: none yet.');
      eq(QUESTIONS.map((q) => q.id).join(','), 'fun,clarity,looks,speed');
    },
  },
  {
    name: 'playtest layout: the card and the notes panel fit every size in both text sizes, nothing overlaps, phone targets 44 px',
    fn() {
      for (const sz of SIZES) for (const big of [false, true]) {
        const tag = `${sz.name} ${big ? 'Large' : 'Normal'}`;
        const win = { x: 0, y: 0, w: sz.vw, h: sz.vh };
        const L = cardLayout(sz.vw, sz.vh, { big, touch: sz.touch, min: 120 });
        eq(L.scroll, false, `${tag}: card fits without scrolling`);
        assert(inside(L.box, { x: 8, y: 8, w: sz.vw - 16, h: sz.vh - 16 }), `${tag}: card inside the window ${JSON.stringify(L.box)}`);
        const nums = L.rows.flatMap((r) => r.btns), labels = L.rows.map((r) => r.label);
        const controls = [...nums, L.input, L.save, L.later];
        const all = [L.title, L.sub, ...labels, ...controls, L.status];
        for (const r of all) assert(inside(r, L.box), `${tag}: ${JSON.stringify(r)} inside the card`);
        for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert(!overlap(all[i], all[j]), `${tag}: ${JSON.stringify(all[i])} overlaps ${JSON.stringify(all[j])}`);
        for (const b of controls) {
          assert(b.h >= (sz.touch ? 44 : 28), `${tag}: ${b.h} px high`);
          assert(b.w >= (sz.touch ? 36 : 28), `${tag}: ${b.w} px wide`);
        }
        // the ratings sit above the line, the line above Save and Not now (a mis-tap on a 5 never saves)
        assert(Math.max(...nums.map((b) => b.y + b.h)) < L.input.y, `${tag}: ratings above the line`);
        assert(L.input.y + L.input.h < L.save.y, `${tag}: the line above the buttons`);
        assert(linesFor(WORDS.cardSub(120), L.sub.w, big) * L.lh <= L.sub.h, `${tag}: room for the sub line`);
        if (sz.vh < 500) eq(L.cols, 2, `${tag}: two columns on a short phone`);
        // the notes panel
        for (const count of [0, 3, 150]) {
          const N = notesLayout(sz.vw, sz.vh, { big, touch: sz.touch, count });
          eq(N.scroll, false, `${tag}: notes fit`);
          assert(inside(N.box, { x: 8, y: 8, w: sz.vw - 16, h: sz.vh - 16 }) && inside(N.box, win), `${tag}: notes inside the window`);
          const nAll = [N.title, N.sub, N.text, N.rate, N.copy, N.close, N.status];
          for (const r of nAll) assert(inside(r, N.box), `${tag}: notes ${JSON.stringify(r)} inside`);
          for (let i = 0; i < nAll.length; i++) for (let j = i + 1; j < nAll.length; j++) assert(!overlap(nAll[i], nAll[j]), `${tag}: notes overlap ${i} ${j}`);
          for (const b of [N.rate, N.copy, N.close]) assert(b.h >= (sz.touch ? 44 : 28) && b.w >= 100, `${tag}: notes button ${JSON.stringify(b)}`);
          assert(N.text.h >= 2 * N.lh, `${tag}: room for the notes text`);
          assert(linesFor(WORDS.notesSub(count), N.sub.w, big) * N.lh <= N.sub.h, `${tag}: room for the notes sub line (${count})`);
        }
      }
    },
  },
  {
    name: 'playtest Settings: the Playtest notes button sits in the Options title bar, clear of the title, the close box and every other button',
    fn() {
      const json = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
      const font = new BitmapFont(json('assets/ui/font.json'));
      const large = new BitmapFont(json('assets/ui/font_large.json'), null, { fallback: font });
      const noop = () => {};
      const ctx = new Proxy({}, { get: (_, k) => (k === 'globalAlpha' ? 1 : noop), set: () => true });
      const LAYERS = [
        { name: 'desktop 640x360', touch: false, W: 640, H: 360 },
        { name: 'phone 844x390 (780x360)', touch: true, W: 780, H: 360, css: 844 / 780 },
        { name: 'phone 667x375 (640x360)', touch: true, W: 640, H: 360, css: 667 / 640 },
      ];
      let pressed = 0;
      // the worst case: every title button on (Invite, Replays, Chronicle, Back up, Playtest notes, Use my phone; a phone
      // offers Use my phone too: src/net/second_coop.js canOpen is false only on the paired phone screen itself)
      for (const ly of LAYERS) for (const size of ['normal', 'large']) {
        const act = { setOption: noop, close: noop, logout: noop, canInvite: () => true, invite: noop, replays: noop, chronicle: noop, backupHero: noop,
          playtestNotes: () => { pressed++; }, usePhone: noop, canPhone: () => true };
        const g = createGfx({ font, large, win: { frames: {}, colors: {} }, ui: { frames: {}, slices: {} }, makeCanvas: () => ({ getContext: () => ctx }) });
        const texts = [];
        const measure = g.textW.bind(g);
        g.text = (c, s, x, y, color, o = {}) => {
          const isL = o.large || (g.big && !o.small);
          const w = measure(String(s), o.small ? 'small' : !!o.large);
          texts.push({ s: String(s), x: o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x, y, w, h: isL ? 11 : 7 });
          return w;
        };
        for (const k of ['window', 'rect', 'outline', 'icon', 'iconIn', 'gauge', 'num', 'scrim', 'line', 'sweep']) g[k] = noop;
        g.setTextSize(size);
        const env = { g, L: hudLayout({ touch: ly.touch, minHit: ly.touch ? hitPx(ly.css) : 15, W: ly.W, H: ly.H }), hover: null, charArt: { portrait: noop, draw: noop } };
        const regions = [];
        g.textScope(() => drawOptions(ctx, env, {}, {}, regions, act, { ...JSON.parse(JSON.stringify(DEFAULT_OPTIONS)) }));
        const tag = `${ly.name} ${size}`;
        const R = regions.find((r) => r.kind === 'window' && r.id === 'menu').rect;
        const mine = regions.find((r) => r.label === 'playtest_notes');
        assert(mine, `${tag}: Playtest notes drawn`);
        assert(inside(mine.rect, R), `${tag}: inside the window`);
        const closeBox = regions.find((r) => r.kind === 'button' && r.tip && r.tip.title === 'Close');
        const others = regions.filter((r) => r.kind === 'button' && r !== mine && r.rect.y <= R.y + 4);
        assert(others.length >= 6, `${tag}: every title button drawn (${others.length})`);
        // tighter buttons keep their height and stay wide enough to hit (Story at Normal was 40 css px wide before this lane)
        for (const o of others.filter((r) => r !== closeBox)) assert(!ly.touch || (o.rect.w * ly.css >= 36 && o.rect.h === Math.min(Math.max(16, env.L.minHit || 0), 22)), `${tag}: ${o.label} ${JSON.stringify(o.rect)} big enough`);
        for (const o of others) assert(!overlap(mine.rect, o.rect), `${tag}: meets ${o.label || 'close'}`);
        assert(!overlap(mine.rect, closeBox.rect), `${tag}: clear of the close box`);
        const title = texts.find((t) => t.s === 'Options');
        for (const b of regions.filter((r) => r.kind === 'button' && r.rect.y <= R.y + 4 && r !== closeBox)) assert(b.rect.x >= title.x + title.w, `${tag}: ${b.label} clear of the Options title`);
        const word = texts.find((t) => t.s === 'Notes' || t.s === 'Playtest notes');
        assert(word && inside(word, mine.rect), `${tag}: its word inside the button`);
        mine.on();
      }
      eq(pressed, LAYERS.length * 2, 'the button opens the notes');
    },
  },
  {
    name: 'playtest module: no network calls, no em dashes, works with no DOM, menus.js and ui.js hooks stay small',
    fn() {
      const src = fs.readFileSync(path.join(ROOT, 'src/ui/playtest.js'), 'utf8');
      for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'RTCPeerConnection', 'navigator.share', 'EventSource', 'import(']) assert(!src.includes(bad), `no ${bad}`);
      assert(!/\u2014/.test(src), 'no em dashes in playtest.js');
      for (const w of Object.values(WORDS)) { const s = typeof w === 'function' ? `${w(1)} ${w(2)}` : w; assert(!/\u2014|\u2013/.test(s), `dash in ${s}`); }
      const pt = createPlaytest({ storage: fakeStorage(), doc: null, win: null });
      pt.clock.addPlayed(30 * MIN);
      for (let t = 0; t < 7000; t += 16) pt.frame(t, { playing: true });
      eq(pt.openCard(), false, 'no DOM: nothing opens'); eq(pt.isOpen, null);
      const menus = fs.readFileSync(path.join(ROOT, 'src/ui/menus.js'), 'utf8');
      eq(menus.split('\n').filter((l) => /playtest/i.test(l)).length, 2, 'two lines in menus.js (the button, the tighter title bar)');
      const ui = fs.readFileSync(path.join(ROOT, 'src/ui/ui.js'), 'utf8');
      assert(ui.split('\n').filter((l) => /playtest/i.test(l)).length <= 8, 'a few lines in ui.js');
    },
  },
];
