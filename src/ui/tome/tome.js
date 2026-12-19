// Grand tome windows (wintome lane, Scott 2026-12-18: "Start the other windows too"). Every full window, menu and
// dialog in the Grand tome look: vellum pages with gilt rings and illuminated corners for most windows, an open book
// (leather cover, two vellum leaves) for the quest log, talents and the character sheet, tan leather with stitching and
// brass rivets for the bags and the chest, wax-seal close buttons, smooth serif text, item rarity colours kept.
//
// How it hooks in (nothing outside src/ui/ changes):
//   const tome = createTome(g)            wraps g.window, the two bitmap fonts' draw, g.num and g.gauge with
//                                         dispatchers: on the hi-res window layer (ctx.__tome, hires.js) they draw the
//                                         tome look, on any other context they call exactly what was there before. So
//                                         the HUD (the hudgrand lane's), the title screens and Classic are untouched.
//   tome.begin(layout, devW, devH, on, minHit)   once per frame (ui.js); on = options.hudStyle is not classic, in play
//   tome.ctx                              the hi-res context to hand the windows (null when off)
//   tome.as(id, fn)                       draw window `id` (its frame kind: book, satchel or page)
//   tome.frame(...)                       menus.js frame(): the window, its illuminated title and the wax seal close
//   tome.itemSlot(...)                    the gilt item well with the rarity ring and shape
//   tome.sk                               the skin object skin_windows.js draws the quest log and character with
//   tome.composite(devCtx)                ui.drawMapPass: the layer onto the game canvas, under the HUD layer
//
// Text colour: the windows were drawn for dark panels and name light colours ('white', 'cream', 'gray', 'gold'). Each
// tome surface records whether it is vellum (light) or leather (dark); text over vellum turns into ink (theme.js
// ON_VELLUM, rarity into its ink version), text over leather keeps its colour with a soft shadow.
import { createHiRes } from './hires.js';
import { vectorDraw, vectorNum } from './text.js';
import * as P from './paint.js';
import { inkFor, INK, LIGHT, PAGE, VELLUM, RING } from './theme.js';
import { resolveColor } from '../../core/font.js';
import { drawQuestLogSkin, drawCharacterSkin } from '../skin_windows.js';

/** options.hudStyle (shared with the hudgrand lane, which adds the Settings row): 'tome' (default) or 'classic'. */
export const HUD_STYLES = ['tome', 'classic'];
export function hudStyleFrom(options, url = null) {
  const q = url && url.get ? url.get('hudstyle') : null;
  if (HUD_STYLES.includes(q)) return q;
  return options && options.hudStyle === 'classic' ? 'classic' : 'tome';
}

/** Window id -> frame kind. The open-book windows, the leather ones, and every other window is a vellum page. */
export const BOOK = new Set(['quests', 'talents', 'character']);
export const SATCHEL = new Set(['bags', 'chest']);
export function kindOf(id) { return BOOK.has(id) ? 'book' : SATCHEL.has(id) ? 'satchel' : id === 'tip' ? 'tip' : 'page'; }

/** A large pane in a colour scheme (the talents' weakness tracks are violet) is vellum washed in that colour. */
const TINT = { violet: 'rgba(110,60,170,0.20)', forest: 'rgba(50,120,50,0.16)', crimson: 'rgba(150,40,30,0.14)', ember: 'rgba(210,140,40,0.20)' };
const NUM = { white: '#fff6e0', crit: '#ffd84a', heal: '#8fe07a', mp: '#6ab3e4', poison: '#7be35a', gray: '#c9c2b0', red: '#ff6a4a' };
const BAR = {
  hp: ['#e2503c', '#8e1610'], hp_mid: ['#e8a04a', '#9a5a10'], hp_low: ['#e0402c', '#6a0a08'], mp: ['#6aa6ff', '#1f3d8a'],
  exp: ['#c08aff', '#5a2a90'], atb: ['#f5d987', '#8d6420'], fury: ['#eba14d', '#9a4a10'], lag: ['#f6e6b0', '#c9a24e'],
};

// the repo serif for the windows' text (the same face minimap.js loads for the map; adding it twice is harmless)
let fontAsked = false;
function ensureSerif() {
  if (fontAsked || typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return;
  fontAsked = true;
  try {
    const at = (f) => new URL(`../../../assets/fonts/${f}`, import.meta.url).href;
    for (const [f, style] of [['lr_map_serif.woff', 'normal'], ['lr_map_serif_italic.woff', 'italic']]) new FontFace('LR Map Serif', `url(${at(f)})`, { style }).load().then((ff) => document.fonts.add(ff)).catch(() => {});
  } catch { /* the fallback serifs */ }
}

export function createTome(g, opts = {}) {
  ensureSerif();
  const hi = createHiRes(opts.makeCanvas || null);
  let on = false, cur = null, firstStd = false, mainRect = null, minHit = 0, lastLayout = null;
  const surfaces = [];   // this frame's surfaces, device px: { x0, y0, x1, y1, light }

  const isT = (ctx) => !!(ctx && ctx.__tome && on);
  function surface(ctx, x, y, w, h, light) {
    const m = ctx.__realTf();
    const a = m.transformPoint ? m.transformPoint({ x, y }) : { x: m.a * x + m.e, y: m.d * y + m.f };
    const b = m.transformPoint ? m.transformPoint({ x: x + w, y: y + h }) : { x: m.a * (x + w) + m.e, y: m.d * (y + h) + m.f };
    const sx0 = Math.min(a.x, b.x), sy0 = Math.min(a.y, b.y), sx1 = Math.max(a.x, b.x), sy1 = Math.max(a.y, b.y);
    surfaces.push({ x0: sx0, y0: sy0, x1: sx1, y1: sy1, light });
    hi.mark(sx0, sy0, sx1, sy1);
  }
  hi.onHole = (x, y, w, h) => { if (on && hi.ctx) surface(hi.ctx, x, y, w, h, false); };
  if (opts.ctx && opts.ctx.__tome) { const c0 = opts.ctx.clearRect; opts.ctx.clearRect = (x, y, w, h) => { if (c0) c0.call(opts.ctx, x, y, w, h); if (on) surface(opts.ctx, x, y, w, h, false); }; }
  function lightAt(dx, dy) {
    for (let i = surfaces.length - 1; i >= 0; i--) { const s = surfaces[i]; if (dx >= s.x0 && dx < s.x1 && dy >= s.y0 && dy < s.y1) return s.light; }
    return false;
  }
  /** The look of a text run at device point (dx, dy). */
  function paint(c, ctx, dx, dy, o) {
    hi.mark(dx - 4, dy - 60, dx + 900, dy + 60);   // a text run reaches right of its start: a generous box
    const light = lightAt(dx, dy);
    if (light) return { fill: inkFor(c, resolveColor), shadow: null, outline: o && o.outline ? 'rgba(246,234,203,0.9)' : false };
    const hex = resolveColor(c);
    return { fill: hex, shadow: (o && o.shadow === false) ? null : 'rgba(10,5,2,0.85)' };
  }

  // ---------------------------------------------------------------- dispatchers on g
  const kind = () => kindOf(cur);
  function tomeWindow(ctx, x, y, w, h, frame = 'std', scheme = 'blue', alpha = 0.92) {
    if (w <= 0 || h <= 0) return;
    const k = kind();
    if (frame !== 'thin') {
      if (frame === 'field') { P.vellum(ctx, x, y, w, h, { inset: true }); surface(ctx, x, y, w, h, true); return; }
      const main = !firstStd && w >= 100 && h >= 60;
      if (main) { firstStd = true; mainRect = { x, w }; }
      if (k === 'tip') { P.vellum(ctx, x, y, w, h, { tip: true }); surface(ctx, x, y, w, h, true); return; }
      if (main && k === 'book') { P.leather(ctx, x, y, w, h); surface(ctx, x, y, w, h, false); return; }
      if (main && k === 'satchel') { P.leather(ctx, x, y, w, h, { satchel: true }); surface(ctx, x, y, w, h, false); return; }
      P.vellum(ctx, x, y, w, h, {});
      surface(ctx, x, y, w, h, true);
      if (main && w >= 160 && h >= 120) {
        const s = Math.min(30, w / 6, h / 5);
        P.corner(ctx, x - 1, y - 1, s, 1, 1); P.corner(ctx, x + w + 1, y - 1, s, -1, 1);
        P.corner(ctx, x - 1, y + h + 1, s, 1, -1); P.corner(ctx, x + w + 1, y + h + 1, s, -1, -1);
      }
      return;
    }
    const small = h <= Math.max(30, minHit + 2);   // a button, a tab, a row (a phone's are touch size): taller is a pane
    // a small square crimson button is a close (the frame's 'x', a phone's big X): the wax seal
    if (scheme === 'crimson' && Math.max(w, h) <= Math.max(22, minHit + 2) && Math.abs(w - h) <= Math.max(w, h) * 0.3) { P.seal(ctx, x + w / 2, y + h / 2, Math.min(Math.min(w, h) / 2 + 1.5, 15), { mark: null }); surface(ctx, x, y, w, h, false); return; }
    const tint = TINT[scheme] || null;
    if (small && (scheme === 'ember' || scheme === 'crimson' || scheme === 'forest' || scheme === 'violet')) {
      P.button(ctx, x, y, w, h, scheme === 'ember' ? 'on' : scheme); surface(ctx, x, y, w, h, false); return;
    }
    // blue / slate: panes, list columns, unpicked buttons
    if (k === 'satchel') { P.button(ctx, x, y, w, h, 'leather'); surface(ctx, x, y, w, h, false); return; }
    if (small) { P.button(ctx, x, y, w, h, 'vellum'); surface(ctx, x, y, w, h, true); return; }
    if (k === 'book') { P.page(ctx, x, y, w, h, { side: sideOf(x, w), tint }); surface(ctx, x, y, w, h, true); return; }
    P.vellum(ctx, x, y, w, h, { inset: true, tint }); surface(ctx, x, y, w, h, true);
  }

  // g.window is a property the skins assign (skin.js applySkin): keep their choice as `inner`, answer with a dispatcher
  let inner = g.window;
  const dispatch = function windowDispatch(ctx, ...a) { return isT(ctx) ? tomeWindow(ctx, ...a) : inner.call(this, ctx, ...a); };
  Object.defineProperty(g, 'window', { configurable: true, enumerable: true, get: () => dispatch, set: (fn) => { inner = fn; } });

  for (const f of [g.font, g.large]) {
    if (!f || f.__tomeWrapped) continue;
    const draw0 = f.draw;
    f.draw = function drawTome(ctx, text, x, y, o = {}) {
      if (isT(ctx)) { hi.mark(); return vectorDraw(this, ctx, text, x, y, o, paint); }
      return draw0.call(this, ctx, text, x, y, o);
    };
    f.__tomeWrapped = true;
  }
  const num0 = g.num;
  g.num = function numTome(ctx, s, x, y, variant = 'white', big = false, align = 'center') {
    if (!isT(ctx)) return num0.call(this, ctx, s, x, y, variant, big, align);
    return vectorNum(ctx, String(s), x, y, NUM[variant] || NUM.white, big, align);
  };
  // a filled rect, a scrim or a hole in the layer is a surface too (a dark chip behind a label keeps its light text)
  const parseFill = (c) => {
    if (typeof c !== 'string') return null;
    let m = /^#([0-9a-f]{6})$/i.exec(c);
    if (m) { const v = parseInt(m[1], 16); return { l: (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255, a: 1 }; }
    m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\)$/i.exec(c);
    if (m) return { l: (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) / 255, a: m[4] == null ? 1 : +m[4] };
    return null;
  };
  const rect0 = g.rect;
  g.rect = function rectTome(ctx, x, y, w, h, color) {
    if (!isT(ctx)) return rect0.call(this, ctx, x, y, w, h, color);
    const f = parseFill(color);
    // a see-through dark band (a row stripe made for an ink panel) on vellum turns into a light sepia wash
    if (f && f.a < 0.5 && f.l < 0.35 && w >= 6 && h >= 4) {
      const m = ctx.__realTf(), p = m.transformPoint ? m.transformPoint({ x: x + w / 2, y: y + h / 2 }) : null;
      if (p && lightAt(p.x, p.y)) color = `rgba(122,86,40,${(f.a * 0.45).toFixed(3)})`;
    }
    rect0.call(this, ctx, x, y, w, h, color);
    if (w >= 6 && h >= 6 && f && f.a >= 0.5) surface(ctx, x, y, w, h, f.l > 0.55);
  };
  const scrim0 = g.scrim;
  g.scrim = function scrimTome(ctx, x, y, w, h, a = 150) {
    scrim0.call(this, ctx, x, y, w, h, a);
    if (isT(ctx) && a >= 100 && w >= 6 && h >= 6) surface(ctx, x, y, w, h, false);
  };
  const gauge0 = g.gauge;
  g.gauge = function gaugeTome(ctx, x, y, w, frac, gk = 'hp', thin = false, lag = null) {
    if (!isT(ctx)) return gauge0.call(this, ctx, x, y, w, frac, gk, thin, lag);
    const fh = g.gaugeHeight(thin), h = Math.max(3, fh - 2), by = y + (fh - h) / 2, r = h / 2;
    if (gk === 'hp') gk = frac > 0.5 ? 'hp' : frac > 0.25 ? 'hp_mid' : 'hp_low';
    P.roundRect(ctx, x, by, w, h, r); ctx.fillStyle = 'rgba(40,20,8,0.55)'; ctx.fill();
    const fill = (f, c) => { const fw = w * Math.max(0, Math.min(1, f)); if (fw <= 0.3) return; const gr = ctx.createLinearGradient(0, by, 0, by + h); gr.addColorStop(0, c[0]); gr.addColorStop(1, c[1]); ctx.save(); P.roundRect(ctx, x, by, w, h, r); ctx.clip(); ctx.fillStyle = gr; ctx.fillRect(x, by, fw, h); ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x, by, fw, h * 0.4); ctx.restore(); };
    if (lag != null) fill(lag, BAR.lag);
    fill(frac, BAR[gk] || BAR.hp);
    ctx.lineWidth = 0.6; ctx.strokeStyle = 'rgba(60,30,10,0.85)'; P.roundRect(ctx, x, by, w, h, r); ctx.stroke();
    ctx.lineWidth = 0.4; ctx.strokeStyle = 'rgba(233,200,115,0.7)'; P.roundRect(ctx, x - 0.6, by - 0.6, w + 1.2, h + 1.2, r + 0.6); ctx.stroke();
    return fh;
  };

  // ---------------------------------------------------------------- the window pieces
  /** menus.js frame(): the window, the title with its illuminated initial, a ruled header, the wax seal close. */
  function frame(ctx, env, r, title, regions, act, id) {
    const k = kind();
    g.window(ctx, r.x, r.y, r.w, r.h, 'std', 'blue', 0.97);
    regions.push({ rect: r, kind: 'window', id });
    const light = k === 'page';
    title = String(title || '');
    const s = 16, ix = r.x + 6, iy = r.y + 3;
    if (title) {
      P.initial(ctx, title[0], ix, iy, s, k === 'book' ? 'red' : 'blue');
      const room = r.w - (ix + s + 4 - r.x) - 30;
      g.text(ctx, g.clip(title.slice(1), room, true), ix + s + 1.5, r.y + 4, light ? INK.rubric : LIGHT.gilt, { large: true, shadow: !light });
    }
    P.rule(ctx, r.x + 8, r.y + 22, r.w - 16, { ink: light });
    const sz = Math.max(16, env.L.minHit || 0);
    const cr = { x: r.x + r.w - 4 - sz, y: r.y + 3, w: sz, h: Math.min(sz, 22) };
    if (env.L.touch) cr.h = sz;
    closeSeal(ctx, r.x + r.w - 13, r.y + 12, env.hover && hoverIn(env.hover, cr));
    regions.push({ rect: cr, kind: 'button', on: () => act.close(id), tip: { title: 'Close', sub: 'Esc' } });
  }
  /** An open book's leaf left or right of the spine (the main frame's middle): the gutter shade goes on the spine side. */
  function sideOf(x, w) { return mainRect ? (x + w / 2 < mainRect.x + mainRect.w / 2 ? 'l' : 'r') : null; }
  const hoverIn = (h, c) => h.x >= c.x && h.x < c.x + c.w && h.y >= c.y && h.y < c.y + c.h;
  function closeSeal(ctx, cx, cy, hot = false) { P.seal(ctx, cx, cy, 8, { mark: 'x', hot }); surface(ctx, cx - 8, cy - 8, 16, 16, false); }

  /** The item well (menus.js itemSlot, skin_windows rewards). */
  function itemSlot(ctx, env, r, it, emptyIcon, itemInfo) {
    const i = it ? itemInfo(it) : null;
    P.slot(ctx, r.x, r.y, r.w, r.h, i ? i.rarity : null, { empty: !i });
    surface(ctx, r.x, r.y, r.w, r.h, false);
    if (i) {
      g.iconIn(ctx, i.icon || 'icon_bag', r.x, r.y, r.w, r.h);
      P.rarityRing(ctx, r.x, r.y, r.w, r.h, i.rarity || 'common');
      const q = it.qty || 1;
      if (q > 1) g.num(ctx, String(q), r.x + r.w - 2, r.y + r.h - 12, 'white', false, 'right');
    } else if (emptyIcon) g.iconIn(ctx, emptyIcon, r.x, r.y, r.w, r.h, 0.3);
  }

  // the skin object skin_windows.js (the quest log and the character sheet) draws through
  const font = (big) => (big ? g.large : g.font);
  const sk = {
    id: 'tome', tome: true,
    get window() { return g.window; },
    page(ctx, x, y, w, h, side = null) { P.page(ctx, x, y, w, h, { side: side || sideOf(x, w) }); surface(ctx, x, y, w, h, true); },
    quality(ctx, x, y, w, h, rarity) { P.rarityRing(ctx, x, y, w, h, rarity); },
    ink(ctx, s, x, y, color, o = {}) { return font(o.big).draw(ctx, s, x, y, { color, align: o.align || 'left', shadow: false }).width; },
    font, itemSlot, frame, closeSeal, initial: P.initial, rule: P.rule,
    C: { ink: '#120a06', inkText: INK.text, sepia: INK.sub, rubric: INK.rubric, page: PAGE.top, pageLo: PAGE.mid, pageEdge: PAGE.edge, gilt: '#e9c873', bronze: '#c9a24e', bronzeLo: RING.dark, bronzeHi: '#f5d987', spark: '#fff1b8' },
    tones: {},
  };
  Object.defineProperty(sk, 'big', { get: () => g.big });

  const api = {
    sk, frame, itemSlot, closeSeal, paint: P,
    // the quest log and the character sheet: the Lantern skin's layouts (skin_windows.js) in the tome look
    drawQuestLog: (ctx, env, m, st, regions, act) => drawQuestLogSkin(ctx, env, m, st, regions, act, sk),
    drawCharacter: (ctx, env, m, st, regions, act) => drawCharacterSkin(ctx, env, m, st, regions, act, sk),
    get on() { return on; },
    get ctx() { return on ? (opts.ctx || hi.ctx) : null; },
    get used() { return hi.used; },
    /** Is `ctx` the hi-res window layer right now? */
    is: isT,
    begin(layout, devW, devH, want, hit = 0) {
      surfaces.length = 0; cur = null; firstStd = false; minHit = hit || 0; lastLayout = layout;
      if (opts.ctx) { on = !!want; return on ? opts.ctx : null; }   // tests: a recording context stands in for the layer
      on = !!(want && layout && devW > 0 && devH > 0 && typeof document !== 'undefined');
      if (on) { hi.begin(layout, devW, devH); surfaces.length = 0; }
      return on ? hi.ctx : null;
    },
    /** Draw window `id` with its own frame kind. */
    as(id, fn) {
      const pc = cur, pf = firstStd, pm = mainRect;
      cur = id; firstStd = false; mainRect = null;
      try { return fn(); } finally { cur = pc; firstStd = pf; mainRect = pm; }
    },
    /** How many surfaces this frame so far (pair with rectsSince). */
    mark() { return surfaces.length; },
    /** The surfaces drawn since mark `n`, in HUD layer px (ui.js clears them out of the HUD layer). */
    rectsSince(n) {
      const l = hi.layout || lastLayout, out = [];
      if (!on || !l) return out;
      for (let i = n; i < surfaces.length; i++) {
        const s = surfaces[i];
        out.push({ x: (s.x0 - l.ox) / l.base, y: (s.y0 - l.oy) / l.base, w: (s.x1 - s.x0) / l.base, h: (s.y1 - s.y0) / l.base });
      }
      return out;
    },
    /** Record a surface drawn by hand (light: vellum). */
    surface(ctx, x, y, w, h, light) { if (isT(ctx)) surface(ctx, x, y, w, h, light); },
    composite(dev) { if (on) hi.composite(dev); },
    /** The windows' holes this frame, device px (ui.drawTomeUnder keeps the HUD frames out of them). */
    get holes() { return on ? hi.holes : []; },
    vellumTone: VELLUM,
  };
  g.tome = api;   // window code asks g.tome.is(ctx) before drawing a tome piece
  return api;
}
