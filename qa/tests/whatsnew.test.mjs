// title2d lane (2026-11-28): the welcome screen's "New this week" card reads one list (src/data/whatsnew.js, newest
// first), and Settings says the 2D view is frozen beside the 2D/3D switch.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { BitmapFont } from '../../src/core/font.js';
import { createGfx } from '../../src/ui/gfx.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { DEFAULT_OPTIONS } from '../../src/ui/save.js';
import { WHATSNEW } from '../../src/data/whatsnew.js';
import { NEWS } from '../../src/data/news.js';
import { PROGRESSION } from '../../src/data/progression.js';
import { drawTitle } from '../../src/ui/title.js';
import { drawOptions, R3D_NOTE_SHORT } from '../../src/ui/menus.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const font = new BitmapFont(json('assets/ui/font.json'));
const large = new BitmapFont(json('assets/ui/font_large.json'), null, { fallback: font });
const noop = () => {};
const grad = () => ({ addColorStop: noop });
const ctx = new Proxy({}, {
  get: (_, k) => (k === 'globalAlpha' ? 1 : k === 'canvas' ? { width: 640, height: 360 } : k === 'getTransform' ? () => ({ e: 0, f: 0 })
    : k === 'createLinearGradient' || k === 'createRadialGradient' ? grad : noop),
  set: () => true,
});
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const DASHES = /[\u2012\u2013\u2014\u2015]/;   // figure, en, em and horizontal-bar dashes
const LAYERS = [
  { name: 'desktop 640x360', touch: false, W: 640, H: 360 },
  { name: 'phone 844x390 (780x360)', touch: true, W: 780, H: 360, css: 844 / 780 },
  { name: 'phone 667x375 (640x360)', touch: true, W: 640, H: 360, css: 667 / 640 },
];

function recordingGfx() {
  const g = createGfx({ font, large, win: { frames: {}, colors: {} }, ui: { frames: {}, slices: {} }, makeCanvas: () => ({ getContext: () => ctx }) });
  const texts = [];
  const measure = g.textW.bind(g);
  g.text = (c, s, x, y, color, o = {}) => {
    const str = String(s), isL = o.large || (g.big && !o.small), w = measure(str, o.small ? 'small' : !!o.large);
    const bx = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
    texts.push({ s: str, x: bx, y: y + (isL ? 2 : 1), w, h: isL ? 11 : 7, color });
    return w;
  };
  for (const k of ['window', 'rect', 'outline', 'icon', 'iconIn', 'gauge', 'num', 'scrim', 'line', 'sweep']) g[k] = noop;
  g.portrait = () => false; g.head = () => false;
  return { g, texts };
}
const envFor = (ly, g, extra = {}) => ({ g, L: hudLayout({ touch: ly.touch, minHit: ly.touch ? hitPx(ly.css) : 15, W: ly.W, H: ly.H }), hover: null,
  charArt: { portrait: noop, draw: noop }, art: { logo: { width: 400, height: 80 } }, ...extra });

export const tests = [
  {
    name: 'whatsnew: one list, newest first, plain words with no em dashes, the Far Margin (cap 50) leads, then Lampfall, Keepers Terrace and the Millrace',
    fn() {
      assert(Array.isArray(WHATSNEW) && WHATSNEW.length >= 2, 'a list');
      const ids = new Set();
      let prev = '9999-99-99';
      for (const e of WHATSNEW) {
        assert(/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/.test(e.id), `id ${e.id} is YYYY-MM-DD-name`);
        assert(!ids.has(e.id), `id ${e.id} is unique`); ids.add(e.id);
        const d = e.id.slice(0, 10);
        assert(d <= prev, `newest first: ${e.id} after ${prev}`); prev = d;
        assert(e.title && e.short && Array.isArray(e.lines) && e.lines.length >= 1 && e.lines.length <= 3, `${e.id}: title, short and 1 to 3 lines`);
        for (const s of [e.title, e.short, ...e.lines]) assert(!DASHES.test(s), `${e.id}: no em or en dash in "${s}"`);
      }
      assert(/Far Margin/.test(WHATSNEW[0].title), `the newest is the Far Margin stage (${WHATSNEW[0].title})`);
      assert(/Lampfall/.test(WHATSNEW[1].title) && /Keepers' Terrace/.test(WHATSNEW[2].title) && /Millrace/.test(WHATSNEW[3].title), 'stage 3, stage 2 then stage 1 follow');
      // whatsnew50 lane (backlog 22): the card's level cap is the game's real cap, so the card cannot lag the next stage again
      const cap = (s) => { const m = /level cap (\d+)/.exec(s); return m ? Number(m[1]) : null; };
      eq(cap(WHATSNEW[0].title), PROGRESSION.maxLevel, `the card's title cap is PROGRESSION.maxLevel (${WHATSNEW[0].title})`);
      eq(cap(WHATSNEW[0].short), PROGRESSION.maxLevel, `the phone chip's cap is PROGRESSION.maxLevel (${WHATSNEW[0].short})`);
      for (const e of WHATSNEW) for (const s of [e.title, e.short]) {
        const c = cap(s);
        assert(c === null || c <= PROGRESSION.maxLevel, `${e.id}: no cap above the real one (${s})`);
      }
      assert(WHATSNEW[0].id !== '2026-12-01-lampfall', 'a new id, so players who closed the Lampfall card see this one (ui.js lexiconRealms.newsSeen keys on the id)');
      assert(!/raid wing 2/.test(WHATSNEW[0].title), 'raid wing 2 no longer leads');
      eq(NEWS, WHATSNEW[0], 'the card data (news.js) is the first entry');
      const harden = WHATSNEW.find((e) => e.id === '2026-11-28-steadier-play').lines.join(' ');
      for (const w of ['Quality: Auto', 'Back up hero', 'Restore hero', 'reconnects', 'host']) assert(harden.includes(w), `the harden entry names ${w}`);
    },
  },
  {
    name: 'whatsnew: the welcome card shows the first entry (desktop title and lines, phone chip), inside the screen',
    fn() {
      for (const ly of LAYERS) {
        const { g, texts } = recordingGfx();
        const env = envFor(ly, g, { title: { news: NEWS, newsSeen: false, markNews: noop } });
        const hero = { id: 'h1', name: 'Tess', cls: 'wayfinder', look: 1, level: 1, zone: 'town' };
        const act = { store: { list: () => [hero], full: () => false }, go: noop, enter: noop, host: noop, join: noop };
        const regions = [];
        g.textScope(() => drawTitle(ctx, env, {}, regions, act, 0));
        const all = texts.map((t) => t.s);
        if (ly.touch) {
          assert(all.includes(`New: ${WHATSNEW[0].short}`), `${ly.name}: the whole chip, not clipped (${all.join(' | ')})`);
          assert(all.some((s) => s.startsWith('New: ') && s.includes('Far Margin')), `${ly.name}: the chip names the Far Margin (${all.join(' | ')})`);
        } else {
          assert(all.includes('New this week'), `${ly.name}: the card heading`);
          assert(all.includes(WHATSNEW[0].title), `${ly.name}: the first entry's title`);
          for (const ln of WHATSNEW[0].lines) assert(all.includes(ln), `${ly.name}: line "${ln}"`);
        }
        assert(!all.some((s) => /Fair Streets|Lampfall/.test(s)), `${ly.name}: the old entries are not shown`);
        const L = env.L;
        for (const t of texts.filter((o) => /Far Margin|Scriptorium|Tollhall|Vellum|New this week/.test(o.s)))
          assert(t.x >= 0 && t.y >= 0 && t.x + t.w <= L.W && t.y + t.h <= L.H, `${ly.name}: "${t.s}" on screen ${JSON.stringify(t)}`);
        assert(regions.some((r) => r.label === 'news'), `${ly.name}: the card can be closed`);
      }
    },
  },
  {
    name: 'title2d Settings: the 2D line is drawn by the 2D/3D switch (desktop under it, phone in the same window), clear of every button',
    fn() {
      for (const ly of LAYERS) for (const size of ['normal', 'large']) for (const preplay of [true, false]) {
        const { g, texts } = recordingGfx();
        g.setTextSize(size);
        const env = envFor(ly, g, { preplay });
        const regions = [];
        const act = { setOption: noop, close: noop, logout: noop, replays: noop, chronicle: noop, backupHero: noop };
        g.textScope(() => drawOptions(ctx, env, {}, {}, regions, act, { ...DEFAULT_OPTIONS }));
        const tag = `${ly.name} ${size} ${preplay ? 'welcome' : 'in game'}`;
        const note = texts.filter((t) => t.color === 'dim' && /2D|3D runs|everywhere/.test(t.s));
        assert(note.length >= 1, `${tag}: the 2D line is drawn`);
        const said = note.map((t) => t.s).join(' ');
        assert(/retire/.test(said) && /3D runs well/.test(said), `${tag}: it says 2D retires once 3D runs well (${said})`);
        if (!ly.touch && size === 'normal') eq(said, '2D view is kept as is and will retire once 3D runs well everywhere.', `${tag}: the full line`);
        else eq(said, R3D_NOTE_SHORT, `${tag}: the short line`);
        assert(!DASHES.test(said), `${tag}: no dash`);
        const R = regions.find((r) => r.kind === 'window' && r.id === 'menu').rect;
        const btn = regions.filter((r) => r.kind === 'button' || r.kind === 'slider');
        for (const t of note) {
          assert(t.x >= R.x + 2 && t.y >= R.y + 2 && t.x + t.w <= R.x + R.w - 2 && t.y + t.h <= R.y + R.h - 2, `${tag}: "${t.s}" inside the window`);
          for (const b of btn) assert(!overlap(t, b.rect), `${tag}: "${t.s}" meets ${b.label || b.kind} ${JSON.stringify(b.rect)}`);
        }
        if (!ly.touch) {
          const sw = regions.find((r) => r.label === 'opt:r3d:false').rect;
          assert(note[0].y >= sw.y + sw.h && note[0].y - (sw.y + sw.h) <= 8, `${tag}: the line sits right under the switch`);
        }
      }
    },
  },
];
