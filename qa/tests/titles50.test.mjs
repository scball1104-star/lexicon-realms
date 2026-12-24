// Titles (stage 4, BRIEF_cap50_far_margin.md section 6.3, Scott's 24 h default applied 2026-12-01): the data
// (src/data/titles.js), the sim (src/sim/titles.js, made by src/sim/renown.js: owned ids and the one shown, additive save
// fields `titles` and `title`), the account-wide mirror in the save layer (src/ui/save.js), the character sheet rows
// (src/ui/titles_ui.js, src/ui/menus.js, src/ui/uivm.js) and the nameplate line (src/render3d/renderer3d.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { duelWorld, fixtureContent } from '../sim/_fixtures.mjs';
import { createWorld } from '../../src/sim/index.js';
import { TITLES, TITLE_ORDER, titleText, cleanTitles } from '../../src/data/titles.js';
import { createCharStore, accountTitles, mirrorTitles, CHAR_KEY, SAVE_VERSION } from '../../src/ui/save.js';
import { shownTitle, nextTitle, standingText, recallLabel, drawTitleRow } from '../../src/ui/titles_ui.js';
import { buildHudModel } from '../../src/ui/uivm.js';
import { buildViewModel } from '../../src/core/viewmodel.js';
import { BitmapFont } from '../../src/core/font.js';
import { createGfx } from '../../src/ui/gfx.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { drawCharacter } from '../../src/ui/menus.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EM = String.fromCharCode(0x2014), EN = String.fromCharCode(0x2013);
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}
function recorder(w) {
  const C = w.internals, out = [], base = C.emit;
  C.emit = (ev) => { out.push(ev); base(ev); };
  return out;
}

// a recording gfx (as qa/tests/uiskin.test.mjs): real text measures, drawing only records text boxes
const json = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const noop = () => {};
const ctx = new Proxy({}, { get: (_, k) => (k === 'globalAlpha' ? 1 : noop), set: () => true });
function recordingGfx() {
  const font = new BitmapFont(json('assets/ui/font.json'));
  const large = new BitmapFont(json('assets/ui/font_large.json'), null, { fallback: font });
  const g = createGfx({ font, large, win: { frames: {}, colors: {} }, ui: { frames: {}, slices: {} }, makeCanvas: () => ({ getContext: () => ctx }) });
  const texts = [];
  const measure = g.textW.bind(g);
  g.text = (c, s, x, y, color, o = {}) => {
    const str = String(s), isL = o.large || (g.big && !o.small), w = measure(str, o.small ? 'small' : !!o.large);
    const bx = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
    texts.push({ s: str, x: bx, y: y + (isL ? 2 : 1), w, h: isL ? 11 : 7, big: isL, color });
    return w;
  };
  for (const k of ['window', 'rect', 'outline', 'icon', 'iconIn', 'gauge', 'num', 'scrim', 'line', 'sweep']) g[k] = noop;
  g.portrait = () => false; g.head = () => false;
  return { g, texts };
}
const LAYERS = [
  { name: 'desktop', touch: false, W: 640, H: 360 },
  { name: 'phone 844x390', touch: true, W: 780, H: 360, css: 844 / 780 },
];
const envFor = (ly, g) => ({ g, L: hudLayout({ touch: ly.touch, minHit: ly.touch ? hitPx(ly.css) : 15, W: ly.W, H: ly.H }), hover: null, charArt: { portrait: noop, draw: noop } });
const inside = (r, R) => r.x >= R.x && r.y >= R.y && r.x + r.w <= R.x + R.w && r.y + r.h <= R.y + R.h;

export const tests = [
  {
    name: 'titles data: the DRAFT titles of the briefs (six of cap 50, the Long Descent\'s floor 10), each with words and how it is earned; no dashes; clean lists keep known ids once, in order',
    fn() {
      // BACKLOG 219 (the Long Descent, slice 2) adds a seventh: the floor 10 depth title, a hero's own (never mirrored)
      eq(TITLE_ORDER.join(), 'of_the_margin,named_twice,who_read_the_page,the_unsold,cartographer,of_the_quiet_month,deep_tenth');
      eq(TITLE_ORDER.map(titleText).join('|'), 'of the Margin|Named Twice|Who Read the Page|the Unsold|Cartographer|of the Quiet Month|of the Tenth Floor');
      for (const t of Object.values(TITLES)) {
        assert(t.text && t.how && ['standing', 'grant', 'cap'].includes(t.by), `${t.id} data`);
        assert(![EM, EN].some((d) => t.text.includes(d) || t.how.includes(d)), `${t.id}: no dashes`);
      }
      eq(titleText('nope'), ''); eq(titleText(null), '');
      eq(cleanTitles(['the_unsold', 'x', 'of_the_margin', 'the_unsold', 7]).join(), 'of_the_margin,the_unsold');
    },
  },
  {
    name: 'titles sim: grant once, show only an owned one or none, refuse unknown; the panel view; the snapshot field for the nameplate',
    fn() {
      const { world: w, pid, p, C } = duelWorld({ cls: 'scribe', level: 20 });
      const ev = recorder(w);
      eq(C.titles.view(p), null, 'none owned');
      eq(C.renown.hud(p), null, 'no Renown view for a level 20 hero with nothing');
      assert(C.titles.grant(p, 'cartographer'), 'granted');
      assert(!C.titles.grant(p, 'cartographer'), 'not twice');
      assert(!C.titles.grant(p, 'made_up'), 'unknown refused');
      eq(ev.filter((e) => e.type === 'title_earned').length, 1, 'one title_earned');
      w.enqueue(pid, { t: 'renown_pick', title: 'the_unsold' });
      assert(w.step().some((e) => e.type === 'title_fail' && e.reason === 'not_owned'), 'cannot show a title not owned');
      eq(p.title, null, 'still none shown');
      w.enqueue(pid, { t: 'renown_pick', title: 'cartographer' });
      assert(w.step().some((e) => e.type === 'title_set' && e.text === 'Cartographer'), 'title_set');
      eq(p.title, 'cartographer');
      eq(C.renown.publicOf(p).title, 'cartographer', 'the snapshot field');
      const hv = C.renown.hud(p);
      assert(hv && hv.titlesOnly && hv.titles.title === 'cartographer' && hv.titles.list.length === 1, 'a hero below the cap with a title gets a titles-only view');
      w.enqueue(pid, { t: 'renown_pick', title: '' });
      w.step();
      eq(p.title, null, 'none shown again');
      eq(JSON.stringify(C.renown.publicOf(p)), '{}', 'nothing on the plate');
    },
  },
  {
    name: 'titles sim: "of the Quiet Month" on reaching 50 (within a second, and on load); saves round-trip; unknown ids and an unowned shown title drop on load',
    fn() {
      const { world: w, pid, p } = duelWorld({ cls: 'warden', level: 49 });
      w.grantXp(pid, 44240);
      eq(p.level, 50);
      for (let i = 0; i < 21; i++) w.step();
      assert(p.titles.includes('of_the_quiet_month'), 'earned at 50');
      p.title = 'of_the_quiet_month';
      const save = w.saveFields(pid);
      eq(save.titles.join(), 'of_the_quiet_month'); eq(save.title, 'of_the_quiet_month');
      const w2 = createWorld({ seed: 2, content: fixtureContent() });
      const q = w2.get(w2.addPlayer({ name: 'Ten', cls: 'mender', zone: 'arena', x: 10, y: 15, level: 10, titles: ['bogus', 'the_unsold'], title: 'cartographer' }));
      eq(q.titles.join(), 'the_unsold', 'unknown ids dropped');
      eq(q.title, null, 'a shown title must be owned');
      const r = w2.get(w2.addPlayer({ name: 'Fresh', cls: 'mender', zone: 'arena', x: 12, y: 15, level: 3 }));
      eq(JSON.stringify(w2.saveFields(r.id).titles), undefined, 'no titles: no save field');
    },
  },
  {
    name: 'titles are account-wide: the save store mirrors every owned title into every hero with a state; the shown title stays each hero\'s own',
    fn() {
      const st = fakeStorage();
      const store = createCharStore(st);
      const a = store.add({ name: 'Ann', cls: 'warden', look: 0 }).char;
      const b = store.add({ name: 'Bea', cls: 'scribe', look: 1 }).char;
      const c = store.add({ name: 'Cal', cls: 'mender', look: 2 }).char;
      store.update(b.id, { state: { v: 2, name: 'Bea', level: 12, titles: ['cartographer'], title: 'cartographer' } });
      store.update(a.id, { state: { v: 2, name: 'Ann', level: 50, titles: ['of_the_margin', 'of_the_quiet_month'], title: 'of_the_margin' } });
      eq(store.get(b.id).state.titles.join(), 'of_the_margin,cartographer,of_the_quiet_month', 'Bea is offered Ann\'s titles');
      eq(store.get(b.id).state.title, 'cartographer', 'Bea still shows her own');
      eq(store.get(a.id).state.titles.join(), 'of_the_margin,cartographer,of_the_quiet_month', 'and Ann Bea\'s');
      eq(store.get(c.id).state, undefined, 'a hero never played has no state to change');
      eq(accountTitles(store.list()).join(), 'of_the_margin,cartographer,of_the_quiet_month');
      const saved = JSON.parse(st.getItem(CHAR_KEY));
      eq(saved.v, SAVE_VERSION, 'the save version is unchanged');
      eq(saved.chars.find((x) => x.id === b.id).state.titles.length, 3, 'written to storage');
      // a restored hero brings its titles in and gets the account's
      const imp = store.importChar({ name: 'Dot', cls: 'inkblade', look: 0, state: { v: 2, name: 'Dot', level: 30, titles: ['the_unsold'] } }).char;
      eq(store.get(imp.id).state.titles.join(), 'of_the_margin,the_unsold,cartographer,of_the_quiet_month');
      eq(store.get(a.id).state.titles.includes('the_unsold'), true, 'everyone gets the import\'s title');
      // the mirrored state loads into the sim with every title
      const w = createWorld({ seed: 9, content: fixtureContent() });
      const p = w.get(w.addPlayer({ name: 'Bea', cls: 'scribe', zone: 'arena', x: 10, y: 15, level: 12, titles: store.get(b.id).state.titles, title: 'cartographer' }));
      eq(p.titles.length, 4); eq(p.title, 'cartographer');
      eq(mirrorTitles({ chars: [] }), 0, 'nothing to mirror');
    },
  },
  {
    name: 'titles UI: the next title cycles through owned ones then none; Standing and Recall words; the model lifts titles for a hero below the cap',
    fn() {
      const T = { list: [{ id: 'of_the_margin', text: 'of the Margin', how: 'x' }, { id: 'named_twice', text: 'Named Twice', how: 'y' }], title: null };
      eq(shownTitle(T), null);
      eq(nextTitle(T), 'of_the_margin');
      eq(nextTitle({ ...T, title: 'of_the_margin' }), 'named_twice');
      eq(nextTitle({ ...T, title: 'named_twice' }), '', 'then none');
      eq(nextTitle(null), '');
      eq(standingText({ q: 3, next: { rank: 5, label: 'Lantern Recall' } }), 'Standing 3. Next: Lantern Recall at 5.');
      eq(standingText({ q: 20, next: null }), 'Standing 20. Every reward earned.');
      eq(recallLabel(null), null);
      eq(recallLabel({ ready: true }).ok, true);
      eq(recallLabel({ ready: false, used: true }).text, 'Lantern Recall: used today');
      for (const s of [standingText({ q: 1, next: { rank: 3, label: 'the Vellum Grey' } }), recallLabel({ casting: { start: 0, end: 1 } }).text]) assert(![EM, EN].some((d) => s.includes(d)), `no dashes: ${s}`);
      // the model: a level 12 hero with a title sees it; Renown stays off the bar
      const { world: w, pid, C, p } = duelWorld({ cls: 'mender', level: 12 });
      C.titles.grant(p, 'the_unsold');
      const snap = w.snapshot();
      const m = buildHudModel(buildViewModel(snap, pid, {}), snap, {});
      eq(m.player.renown, null, 'no Renown on the bar below the cap');
      eq(m.player.titles.list[0].id, 'the_unsold', 'the titles reach the character sheet');
    },
  },
  {
    name: 'titles UI: the Classic character sheet draws the title under the name (a click shows the next), the Recall button and Standing, inside the window',
    fn() {
      const titles = { list: [{ id: 'of_the_margin', text: 'of the Margin', how: 'Reach Standing 1.' }, { id: 'of_the_quiet_month', text: 'of the Quiet Month', how: 'Reach level 50.' }], title: 'of_the_quiet_month' };
      const renown = { level: 6, xp: 100, need: 44240, pending: 0, glow: false, stats: {}, standing: { q: 6, next: { rank: 8, label: 'one more bag slot' }, got: [] }, recall: { ready: true, used: false, casting: null } };
      const m = { quests: [], player: { cls: 'warden', look: 0, name: 'Ash', level: 50, clsName: 'Warden', hp: 2400, hpMax: 2400, res: { kind: 'resolve', cur: 0, max: 100 }, xp: 100, xpToLevel: 44240, renown, titles },
        equip: {}, gold: 132, bag: { size: 16, items: [] }, stats: { sta: 180, str: 180, agi: 9, int: 4, spi: 7, armor: 270, derived: { ap: 360, sp: 0, crit: 0.05 } }, spare: [] };
      let recallSeen = 0;
      for (const ly of LAYERS) for (const size of ['normal', 'large']) for (const mm of [m, { ...m, stats: null }]) {
        const { g, texts } = recordingGfx();
        g.setTextSize(size);
        const env = envFor(ly, g), regions = [], sent = [];
        g.textScope(() => drawCharacter(ctx, env, mm, {}, regions, { send: (c) => sent.push(c) }));
        const tag = `${ly.name} ${size}${mm.stats ? '' : ' (no live stats)'}`;
        const R = regions.find((r) => r.kind === 'window').rect;
        assert(texts.some((t) => t.s === 'of the Quiet Month'), `${tag}: the title drawn`);
        const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        const mine = (t) => t.s === 'of the Quiet Month' || t.s === 'Lantern Recall' || t.s.startsWith('Standing ');
        for (const a of texts.filter(mine)) for (const b of texts) if (a !== b && b.s) assert(!overlap(a, b), `${tag}: "${a.s}" over "${b.s}"`);
        // the Classic sheet's column is full under live stats and Renown: Recall and Standing are drawn only where they
        // fit, above the spare skills (the Lantern skin's sheet is the default; see the done file)
        if (!regions.some((r) => r.label === 'renown:recall')) continue;
        recallSeen++;
        assert(texts.some((t) => t.s === 'Lantern Recall'), `${tag}: the Recall button drawn`);
        for (const t of texts) assert(inside(t, { x: R.x + 2, y: R.y + 2, w: R.w - 4, h: R.h - 4 }), `${tag}: "${t.s}" leaves the window ${JSON.stringify(t)} ${JSON.stringify(R)}`);
        const tr = regions.find((r) => r.label === 'title:next');
        assert(tr && inside(tr.rect, R), `${tag}: the title row is a button inside the window`);
        tr.on();
        eq(JSON.stringify(sent.pop()), JSON.stringify({ t: 'renown_pick', title: '' }), `${tag}: after the last title, none`);
        const rc = regions.find((r) => r.label === 'renown:recall');
        assert(rc && inside(rc.rect, R), `${tag}: the Recall button inside the window`);
        eq(rc.tip && rc.tip.sub, 'Standing 6. Next: one more bag slot at 8.', `${tag}: Standing on the Recall tip`);
        rc.on();
        eq(JSON.stringify(sent.pop()), JSON.stringify({ t: 'renown_pick', recall: true }));
      }
      assert(recallSeen >= 2, `the Recall button is drawn where it fits (${recallSeen} cases)`);
      // drawTitleRow with no titles draws nothing and keeps y
      const { g } = recordingGfx();
      eq(drawTitleRow(ctx, envFor(LAYERS[0], g), null, [], {}, 0, 40, 100), 40);
    },
  },
  {
    name: 'titles: the nameplate draws a friend\'s title under the name (renderer3d reads the snapshot field through titleText)',
    fn() {
      const src = fs.readFileSync(path.join(ROOT, 'src/render3d/renderer3d.js'), 'utf8');
      assert(/import \{ titleText \} from '\.\.\/data\/titles\.js'/.test(src), 'renderer3d imports titleText');
      assert(/e\.kind === 'player' && titleText\(e\.title\)\) font\.draw\(octx, titleText\(e\.title\), x, y \+ 5/.test(src), 'one plate line under the name');
    },
  },
];
