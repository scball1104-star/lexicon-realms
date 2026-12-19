// wintome (2026-12-18): the Grand tome windows on the hi-res window layer (src/ui/tome/). Pure checks with the game's
// own bitmap fonts (measure only), a real gfx object and a recording canvas context:
//   - the palette is the prototype's (D:\LQOnline\hudproto\index.html option 1) and ink on vellum stays legible;
//   - options.hudStyle: Grand tome by default, Classic kept, the ?hudstyle= link override;
//   - Classic is untouched: on any context that is not the tome layer every wrapped gfx call reaches what was there before,
//     with the same arguments, and a skin assigned later (applySkin) still lands;
//   - smooth text keeps the bitmap layout: the same returned width and height, and the serif never runs past the bitmap
//     line's own span (so no clip, wrap or hit region moves);
//   - every window keeps its hit regions: bags, options, help, the quest log and the character sheet push exactly the
//     same regions (kind, id, label, rect) in the tome look as in today's look, on desktop and on a phone layer;
//   - ui.js wiring: the windows draw on the tome layer, their rects are cleared out of the HUD layer, drawMapPass lays
//     the layer down, and tooltips of window regions follow.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { BitmapFont } from '../../src/core/font.js';
import { createGfx } from '../../src/ui/gfx.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { DEFAULT_OPTIONS } from '../../src/ui/save.js';
import { drawOptions, drawBags } from '../../src/ui/menus.js';
import { drawHelp } from '../../src/ui/help.js';
import { drawQuestLogSkin, drawCharacterSkin } from '../../src/ui/skin_windows.js';
import { createTome, hudStyleFrom, kindOf } from '../../src/ui/tome/tome.js';
import { vectorDraw, SIZE } from '../../src/ui/tome/text.js';
import * as TH from '../../src/ui/tome/theme.js';
import { drawTalents2 } from '../../src/ui/talents2.js';
import { buildContent } from '../../src/data/maps/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const font = new BitmapFont(json('assets/ui/font.json'));
const large = new BitmapFont(json('assets/ui/font_large.json'), null, { fallback: font });
const noop = () => {};

/** A canvas 2D context stand-in: every method a no-op, gradients and patterns real enough, text measured at 0.5 em per
 *  character, and a log of fillText calls (x after the transform's translate and scale). */
function fakeCtx(tome = false) {
  const log = [];
  let tf = { a: 1, d: 1, e: 0, f: 0 };
  const stack = [];
  const target = {
    __tome: tome, log, font: '10px serif', globalAlpha: 1, imageSmoothingEnabled: false,
    save() { stack.push({ ...tf }); }, restore() { tf = stack.pop() || tf; },
    translate(x, y) { tf = { ...tf, e: tf.e + x * tf.a, f: tf.f + y * tf.d }; }, scale(x, y) { tf = { ...tf, a: tf.a * x, d: tf.d * y }; },
    setTransform() {}, measureText(s) { const px = parseFloat(/([\d.]+)px/.exec(this.font)[1]); return { width: String(s).length * px * 0.5 }; },
    fillText(s, x, y) { log.push({ s, x: tf.e + x * tf.a, y: tf.f + y * tf.d, scale: tf.a }); }, strokeText() {},
    createLinearGradient: () => ({ addColorStop: noop }), createRadialGradient: () => ({ addColorStop: noop }), createPattern: () => null,
    getTransform() { return { a: tf.a, b: 0, c: 0, d: tf.d, e: tf.e, f: tf.f }; },
  };
  if (tome) target.__realTf = () => ({ a: 3, b: 0, c: 0, d: 3, e: 0, f: 0, transformPoint: (p) => ({ x: p.x * 3, y: p.y * 3 }) });
  return new Proxy(target, { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => { t[k] = v; return true; } });
}

/** A real gfx object over the measure-only fonts; drawing calls that need art are recorded instead. */
function gfx() {
  const plain = fakeCtx(false);
  const g = createGfx({ font, large, win: { frames: {}, colors: {} }, ui: { frames: {}, slices: {} }, makeCanvas: () => ({ getContext: () => plain }) });
  const calls = [];
  for (const k of ['window', 'rect', 'outline', 'icon', 'iconIn', 'gauge', 'num', 'scrim', 'line', 'sweep']) g[k] = (...a) => { calls.push([k, ...a]); return 0; };
  g.gaugeHeight = () => 6;
  g.portrait = () => false; g.head = () => false;
  // the bitmap fonts have no sheet here: drawing through them just measures
  for (const f of [font, large]) if (!f.__testDraw) { f.draw = function draw(ctx, s, x, y) { return { width: this.measure(String(s)), height: this.lineHeight, drawn: String(s).length }; }; f.__testDraw = true; }
  return { g, calls };
}

const LAYERS = [
  { name: 'desktop 640x360', touch: false, W: 640, H: 360 },
  { name: 'phone 844x390 window layer', touch: true, W: 780, H: 360, css: 844 / 780 },
];
const envFor = (ly, g) => ({ g, L: hudLayout({ touch: ly.touch, minHit: ly.touch ? hitPx(ly.css) : 15, W: ly.W, H: ly.H }), hover: null, charArt: { portrait: noop, draw: noop }, me: null, has3d: () => false });
const shape = (regions) => regions.map((r) => ({ kind: r.kind, id: r.id ?? null, label: r.label ?? null, slot: r.slot ?? null, i: r.i ?? null, rect: r.rect ? [r.rect.x, r.rect.y, r.rect.w, r.rect.h].map((v) => Math.round(v * 100) / 100) : null }));

const TALENT_CLASSES = Object.keys(buildContent().builds2.classes);

const quest = { id: 'q1', name: "The Archivist's Forgotten Marginalia and the Weeping Stacks", level: 12, zoneName: 'Willowmere Valley', tracked: true,
  objectives: [{ text: 'Recover torn folios from the Weeping Stacks of the Hollow Lectern', cur: 3, need: 5 }, { text: 'Defeat the Ancient Hollow-Eyed Inkwyrm', cur: 0, need: 1 }],
  text: { offer: 'The glosses are fading. Read them before the ink forgets what it meant. '.repeat(3) }, rewards: { xp: 4600, gold: 170, items: ['potion'], choice: ['potion', 'ether'] } };
const model = () => ({ quests: [quest, { ...quest, id: 'q2', name: 'A Lamp for Lampfall', done: true }], selectedQuest: 'q1',
  player: { cls: 'warden', look: 0, name: 'Wwwwwwwwwwww', level: 45, clsName: 'Warden', hp: 18870, hpMax: 21600, xp: 8450, xpToLevel: 12000, res: { kind: 'resolve', cur: 28, max: 100 } },
  equip: { head: { item: 'potion' } }, gold: 98765, bag: { size: 16, items: [{ item: 'potion', qty: 20 }, null, { item: 'ether', qty: 3 }] },
  stats: { sta: 18, str: 18, agi: 9, int: 4, spi: 7, armor: 27, derived: { ap: 36, sp: 0, crit: 0.05 } }, spare: [] });

/** The fake "today's" skin for skin_windows.js: same measures, nothing drawn. */
function plainSkin(g) {
  const f = (big) => (big ? g.large : g.font);
  return { id: 'lantern', page: noop, quality: noop, itemSlot: noop, font: f, C: { inkText: '#3a2618', sepia: '#7a5634', rubric: '#9a2f22', page: '#eadbb6', pageEdge: '#8a6a40' },
    ink: (ctx, s, x, y, c, o = {}) => f(o.big).measure(String(s)), get big() { return g.big; } };
}

export const tests = [
  {
    name: 'wintome palette: the Grand tome prototype values, and ink on vellum legible',
    fn() {
      eq(JSON.stringify(TH.GILT), JSON.stringify([[0, '#fff1b8'], [0.38, '#e2b85a'], [0.52, '#8d6420'], [0.7, '#c99a3e'], [1, '#f5d987']]), '--gilt');
      eq(JSON.stringify(TH.WAX), JSON.stringify([[0, '#e2554a'], [0.45, '#a81c1c'], [1, '#4a0606']]), 'wax');
      eq(TH.VELLUM.top + TH.VELLUM.mid + TH.VELLUM.bot, '#f3e6c4#dcc697#c9ae7a', 'vellum');
      eq(TH.LEATHER.top + TH.LEATHER.bot + TH.LEATHER.gilt, '#6a2416#3a120a#c9a24e', 'book cover');
      eq(TH.INK.initial, '#1f3d8a', 'illuminated letter'); eq(TH.INK.rubric, '#5a0f0a', 'rubric');
      eq(TH.RARITY.epic, '#a335ee', 'rarity kept from gamedata RARITY_COLOR');
      eq(TH.RARITY_INK.epic, '#7a1fc0', 'epic ink'); eq(TH.RARITY_INK.rare, '#8a6200', 'rare ink');
      // contrast on the darkest vellum stop (WCAG ratio): body text 4.5, every named colour 3
      const rel = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const ratio = (a, b) => { const [x, y] = [rel(a), rel(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const bg = TH.VELLUM.mid;
      for (const k of ['white', 'cream', 'text', 'gray']) assert(ratio(TH.ON_VELLUM[k], bg) >= 4.5, `${k} on vellum ${ratio(TH.ON_VELLUM[k], bg).toFixed(2)}`);
      for (const [k, v] of Object.entries(TH.ON_VELLUM)) assert(ratio(v, bg) >= 3, `${k} on vellum ${ratio(v, bg).toFixed(2)}`);
      // inkFor: names, the rarity hexes, a pale hex darkened, a dark hex kept
      eq(TH.inkFor('white'), TH.INK.text); eq(TH.inkFor('#a335ee'), TH.RARITY_INK.epic); eq(TH.inkFor('#2f6b2a'), '#2f6b2a');
      assert(ratio(TH.inkFor('#ffe0a0'), bg) >= 3, 'a pale colour is darkened to ink weight');
    },
  },
  {
    name: 'wintome option: Grand tome by default, Classic kept, the link overrides; window kinds',
    fn() {
      eq(hudStyleFrom({}), 'tome'); eq(hudStyleFrom(DEFAULT_OPTIONS), 'tome', 'an old save');
      eq(hudStyleFrom({ hudStyle: 'classic' }), 'classic'); eq(hudStyleFrom({ hudStyle: 'nope' }), 'tome');
      eq(hudStyleFrom({ hudStyle: 'tome' }, new URLSearchParams('hudstyle=classic')), 'classic', 'link override');
      for (const id of ['quests', 'talents', 'character']) eq(kindOf(id), 'book', id);
      for (const id of ['bags', 'chest']) eq(kindOf(id), 'satchel', id);
      for (const id of ['menu', 'map', 'dialog', 'help', 'prof']) eq(kindOf(id), 'page', id);
    },
  },
  {
    name: 'wintome Classic untouched: off the tome layer every wrapped call reaches the old one with the same arguments',
    fn() {
      const { g, calls } = gfx();
      const before = g.window;
      createTome(g, { ctx: fakeCtx(true) });
      const plain = fakeCtx(false);
      calls.length = 0;
      g.window(plain, 1, 2, 30, 40, 'std', 'blue', 0.9); g.rect(plain, 1, 2, 3, 4, '#fff'); g.num(plain, '7', 5, 6); g.gauge(plain, 1, 2, 50, 0.5, 'hp'); g.scrim(plain, 0, 0, 9, 9, 120);
      eq(JSON.stringify(calls.map((c) => [c[0], ...c.slice(2)])), JSON.stringify([['window', 1, 2, 30, 40, 'std', 'blue', 0.9], ['rect', 1, 2, 3, 4, '#fff'], ['num', '7', 5, 6, 'white', false, 'center'], ['gauge', 1, 2, 50, 0.5, 'hp', false, null], ['scrim', 0, 0, 9, 9, 120]]), 'same calls');
      assert(calls.every((c) => c[1] === plain), 'same context');
      void before;
      // a skin assigned afterwards (applySkin) is what plain contexts get
      let hit = 0;
      g.window = () => { hit++; };
      g.window(plain, 0, 0, 10, 10);
      eq(hit, 1, 'applySkin still lands');
      // and the tome is off until begin() says so: even the tome context draws the old way
      const tc = fakeCtx(true);
      g.window(tc, 0, 0, 10, 10);
      eq(hit, 2, 'tome off: old window');
    },
  },
  {
    name: 'wintome text: smooth serif keeps the bitmap measures and never runs past the bitmap line',
    fn() {
      const ctx = fakeCtx(false);   // no device transform: the plain canvas-text path (the run cache needs a real canvas)
      for (const [f, s] of [[font, 'Willowbark Cloak of the Lantern Road'], [large, 'Wwwwwwwwwwww'], [font, '{c:gold}98,765{/c} gold and {c:violet}4,600 XP{/c}'], [large, 'iiiiiii lllll'], [font, 'Line one\nA second, longer line here']]) {
        for (const align of ['left', 'center', 'right']) {
          ctx.log.length = 0;
          const r = vectorDraw(f, ctx, s, 100, 10, { align });
          eq(r.width, f.measure(s), `width "${s}"`); eq(r.height, f._lines(s).length * f.lineHeight, `height "${s}"`);
          // each line's runs stay inside [x - span, x + span] for its own bitmap width
          for (const [li, line] of f._lines(s).entries()) {
            const wb = f._runWidth(line);
            const lo = align === 'left' ? 100 : align === 'center' ? 100 - wb / 2 : 100 - wb, hi = lo + wb;
            const runs = ctx.log.filter((l) => Math.abs(l.y - (10 + li * f.lineHeight + f.baseline)) < 0.01);
            assert(runs.length > 0, `line ${li} of "${s}" drawn`);
            for (const l of runs) assert(l.x >= lo - 0.01 && l.x <= hi + 0.01, `${align} "${l.s}" at ${l.x.toFixed(2)} in [${lo}, ${hi}]`);
          }
        }
      }
      // sizes: the serif's capitals match the bitmap capitals
      assert(SIZE.small > 9 && SIZE.small < 12 && SIZE.large > 14 && SIZE.large < 17, 'sizes');
    },
  },
  {
    name: 'wintome windows keep every hit region: bags, options, help, quest log, character and every class\'s talents, desktop and phone',
    fn() {
      const opts = JSON.parse(JSON.stringify(DEFAULT_OPTIONS));
      const act = { setOption: noop, close: noop, logout: noop };
      for (const ly of LAYERS) {
        for (const [name, fn] of [
          ['bags', (c, e, rg, sk) => drawBags(c, e, model(), {}, rg, act)],
          ['options', (c, e, rg, sk) => drawOptions(c, e, model(), {}, rg, act, opts)],
          ['help', (c, e, rg, sk) => drawHelp(c, e, {}, rg, act, {}, opts)],
          ['quests', (c, e, rg, sk) => drawQuestLogSkin(c, e, model(), {}, rg, act, sk)],
          ['character', (c, e, rg, sk) => drawCharacterSkin(c, e, model(), {}, rg, act, sk)],
          ...TALENT_CLASSES.map((cls) => [`talents ${cls}`, (c, e, rg) => drawTalents2(c, e, { player: { cls, level: 50, name: 'Wwwwwwwwwwww', look: 0 }, builds2: { build: { ranks: {}, undo: [], picks: {}, bought: [] }, picks: [], points: { total: 50, spent: 0, free: 50, byTrack: {} } } }, { now: 0 }, rg, { close: noop, toast: noop, b2: noop, range: noop })]),
        ]) {
          for (const size of ['normal', 'large']) {
            // today's look
            const a = gfx(); a.g.setTextSize(size);
            const ra = [];
            a.g.textScope(() => fn(fakeCtx(false), envFor(ly, a.g), ra, plainSkin(a.g)));
            // the Grand tome on its layer
            const b = gfx(); b.g.setTextSize(size);
            const tc = fakeCtx(true), tome = createTome(b.g, { ctx: tc });
            tome.begin({ base: 3, ox: 0, oy: 0 }, 1920, 1080, true, envFor(ly, b.g).L.minHit);
            const rb = [];
            b.g.textScope(() => tome.as(name === 'options' ? 'menu' : name.split(' ')[0], () => fn(tc, envFor(ly, b.g), rb, tome.sk)));
            const tag = `${ly.name} ${size} ${name}`;
            assert(ra.length >= (name === 'help' ? 2 : 4), `${tag}: regions drawn (${ra.length})`);
            eq(JSON.stringify(shape(rb)), JSON.stringify(shape(ra)), `${tag}: same regions`);
            assert(tome.rectsSince(0).length > 0, `${tag}: the tome drew surfaces`);
          }
        }
      }
    },
  },
  {
    name: 'wintome Help: the Training range button sits clear of every row (desktop Normal text; it covered "Smooth zoom")',
    fn() {
      const { g } = gfx();
      const texts = [];
      const t0 = g.text;
      g.text = (c, str, x, y, col, o = {}) => { const w = g.textW(String(str), o.small ? 'small' : !!o.large); const bx = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x; texts.push({ s: String(str), x: bx, y: y + 1, w, h: 8 }); return t0.call(g, c, str, x, y, col, o); };
      const regions = [];
      g.setTextSize('normal');
      g.textScope(() => drawHelp(fakeCtx(false), envFor(LAYERS[0], g), {}, regions, { close: noop, setOption: noop, range: noop }, {}, { hints: true }));
      const rb = regions.find((r) => r.label === 'help:range'), hb = regions.find((r) => r.label === 'help:hints');
      assert(rb && hb, 'both buttons');
      const ov = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert(!ov(rb.rect, hb.rect), 'the two buttons apart');
      for (const t of texts) if (t.s !== 'Training range') assert(!ov(rb.rect, t), `the range button covers "${t.s}"`);
    },
  },
  {
    name: 'wintome ui.js wiring: windows on the tome layer, cleared out of the HUD layer, composited by drawMapPass',
    fn() {
      const src = fs.readFileSync(path.join(ROOT, 'src/ui/ui.js'), 'utf8');
      assert(/const tome = createTome\(g\)/.test(src), 'createTome');
      assert(/tome\.begin\(devL, canvas \? canvas\.width : 0/.test(src), 'begin per frame with the game canvas size');
      assert(/hudStyleFrom\(options, skinQ\) === 'tome'/.test(src), 'reads options.hudStyle');
      for (const id of ['character', 'bags', 'quests', 'map', 'talents', 'menu', 'help', 'prof', 'glyphs']) assert(src.includes(`${id}: () => tome.as('${id}'`), `window ${id} through tome.as`);
      assert(/punchWindows\(ctx, regions, winN0, winN1, L\)/.test(src), 'window rects cleared out of the HUD layer');
      assert(/drawMapPass\(ctx, layout\) \{ if \(mapPass && ctx\) mapPass\.draw\(ctx, layout\); if \(ctx\) tome\.composite\(ctx\); \}/.test(src), 'the layer goes down after the map art, before the HUD layer');
      for (const id of ['wdoor', 'group', 'riddle', 'notes', 'delve', 'rift', 'depth', 'dloot', 'story']) assert(src.includes(`onTome('${id}'`), `card ${id} on the tome layer`);
      const menus = fs.readFileSync(path.join(ROOT, 'src/ui/menus.js'), 'utf8');
      assert(menus.includes('g.tome.is(ctx)) return g.tome.frame'), 'frame() hook');
      assert(menus.includes('g.tome.is(ctx)) return g.tome.itemSlot'), 'itemSlot() hook');
      // the HUD files hudgrand owns are not touched by this lane's hooks
      for (const f of ['hud.js', 'layout.js', 'minimap.js', 'chat_ui.js', 'boss_hud.js', 'debuffs.js']) assert(!fs.readFileSync(path.join(ROOT, 'src/ui', f), 'utf8').includes('tome'), `${f} has no tome hook`);
    },
  },
];
