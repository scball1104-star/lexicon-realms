// Smooth text for the Grand tome windows. The game's text goes through two bitmap fonts (core/font.js: the small
// "Lexicon Main", 7 px capitals on an 11 px line, and the large "Lexicon Title", 11 px capitals on 16). Every window lays
// its text out with their measures (g.textW, g.wrap, g.clip). On the hi-res window layer a draw is turned into canvas
// text in the repo's serif at the same capital height and baseline, fitted inside the bitmap line's own width: so no
// window's layout, wrapping, clipping or hit region moves, only the letters change. Colour codes ({c:gold}..{/c})
// and inline icons keep working; the colour is turned into ink when the text sits on vellum (tome.js decides).
//
//   vectorDraw(font, ctx, text, x, y, opts, paint)   paint(colour, ctx, devX, devY) -> { fill, shadow } for this spot
import { SERIF } from './theme.js';
import { fontTag } from './paint.js';

/** Font size in HUD px per bitmap font: the serif's capitals match the bitmap capitals (7 and 11 px). */
export const SIZE = { small: 10.6, large: 15.6 };

export function sizeFor(font) { return font.lineHeight >= 14 ? SIZE.large : SIZE.small; }

/**
 * Draw `text` as the bitmap font `font` would lay it out, in smooth serif. Returns the bitmap draw's own result
 * ({ width, height, drawn }), so callers that place the next thing after the returned width do not move.
 */
export function vectorDraw(font, ctx, text, x, y, opts = {}, paint = null) {
  text = String(text == null ? '' : text);
  const lines = font._lines(text);
  const lh = opts.lineHeight || font.lineHeight;
  const align = opts.align || 'left';
  const limit = opts.chars == null ? Infinity : opts.chars;
  const size = opts.size || sizeFor(font);
  const pa = ctx.globalAlpha;
  if (opts.alpha != null) ctx.globalAlpha = pa * opts.alpha;
  ctx.save();
  ctx.font = `${opts.italic ? 'italic ' : ''}${size}px ${SERIF}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  let maxW = 0, count = 0;
  const realTf = ctx.__realTf ? ctx.__realTf() : null;
  for (let li = 0; li < lines.length && count < limit; li++) {
    const line = lines[li];
    const wb = font._runWidth(line);
    maxW = Math.max(maxW, wb);
    // runs of one colour (and the icons between them)
    const runs = [];
    const stack = [opts.color || 'white'];
    let cur = '';
    const flush = () => { if (cur) { runs.push({ t: cur, c: stack[stack.length - 1] }); cur = ''; } };
    for (const t of line) {
      if (count >= limit) break;
      if (t.k === 'open') { flush(); stack.push(t.color); continue; }
      if (t.k === 'close') { flush(); if (stack.length > 1) stack.pop(); continue; }
      if (t.k === 'icon') { flush(); runs.push({ icon: t.id, w: font.iconWidth(t.id) }); count++; continue; }
      cur += t.ch; count++;
    }
    flush();
    let wv = 0;
    for (const r of runs) { if (!r.icon) r.w = ctx.measureText(r.t).width; wv += r.w; }
    // trailing spaces in the bitmap measure count as nothing; keep the serif inside the same span
    const s = wv > wb && wv > 0 ? Math.max(0.6, wb / wv) : 1;
    const span = wv * s;
    let pen = x;
    if (align === 'center') pen = opts.width != null ? x + (opts.width - span) / 2 : x - span / 2;
    else if (align === 'right') pen = opts.width != null ? x + opts.width - span : x - span;
    const ly = y + li * lh, base = ly + font.baseline;
    for (const r of runs) {
      if (r.icon) {
        const ic = font.iconResolver && font.iconResolver(r.icon);
        if (ic) { const sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.drawImage(ic.image, ic.x, ic.y, ic.w, ic.h, Math.round(pen), ly + Math.round((lh - ic.h) / 2) - 1, ic.w, ic.h); ctx.imageSmoothingEnabled = sm; }
        pen += r.w * s;
        continue;
      }
      let dx = pen, dy = ly + lh / 2;
      if (realTf) { const p = realTf.transformPoint ? realTf.transformPoint({ x: pen + 1, y: ly + lh / 2 }) : null; if (p) { dx = p.x; dy = p.y; } }
      const look = paint ? paint(r.c, ctx, dx, dy, opts) : { fill: r.c };
      if (realTf && runCached(ctx, realTf, r.t, pen, base, s, size, look, opts, r.w)) { pen += r.w * s; continue; }
      ctx.save();
      ctx.translate(pen, base);
      if (s !== 1) ctx.scale(s, 1);
      if (opts.outline && look.outline !== false) {
        ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.22; ctx.strokeStyle = look.outline || opts.outline; ctx.strokeText(r.t, 0, 0);
      } else if (look.shadow) {
        ctx.fillStyle = look.shadow; ctx.fillText(r.t, size * 0.07, size * 0.07);
      }
      ctx.fillStyle = look.fill;
      ctx.fillText(r.t, 0, 0);
      if (look.bold) ctx.fillText(r.t, size * 0.035, 0);
      ctx.restore();
      pen += r.w * s;
    }
  }
  ctx.restore();
  ctx.globalAlpha = pa;
  return { width: maxW, height: lines.length * lh, drawn: count };
}

// ---- run cache: a run of text drawn once at device pixels, then one drawImage on a whole device pixel (canvas text
// for every line of every window every frame was about half of the windows' frame cost)
const runs = new Map();
let runsBytes = 0;
const RUNS_MAX = 48 * 1024 * 1024;
function runCached(ctx, m, t, pen, base, s, size, look, opts, w) {
  if (typeof document === 'undefined' || m.b || m.c || !(m.a > 0) || opts.chars != null) return false;
  const k = m.a, outline = opts.outline && look.outline !== false ? (look.outline || opts.outline) : '';
  const key = `${t}|${size}|${opts.italic ? 1 : 0}|${look.fill}|${look.shadow || ''}|${outline}|${look.bold ? 1 : 0}|${Math.round(s * 1000)}|${k}|${fontTag()}`;
  let e = runs.get(key);
  if (!e) {
    const padX = size * 0.4, asc = size * 1.05, desc = size * 0.45;
    const cw = Math.ceil((w * s + 2 * padX) * k) + 2, ch = Math.ceil((asc + desc) * k) + 2;
    if (cw * ch > 4e6) return false;
    let c, g;
    try { c = document.createElement('canvas'); c.width = cw; c.height = ch; g = c.getContext('2d'); } catch { return false; }
    if (!g || typeof g.fillText !== 'function' || typeof g.setTransform !== 'function') return false;
    g.setTransform(k, 0, 0, k, padX * k, asc * k);
    g.font = `${opts.italic ? 'italic ' : ''}${size}px ${SERIF}`; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    if (s !== 1) g.scale(s, 1);
    if (outline) { g.lineJoin = 'round'; g.lineWidth = size * 0.22; g.strokeStyle = outline; g.strokeText(t, 0, 0); }
    else if (look.shadow) { g.fillStyle = look.shadow; g.fillText(t, size * 0.07, size * 0.07); }
    g.fillStyle = look.fill; g.fillText(t, 0, 0);
    if (look.bold) g.fillText(t, size * 0.035, 0);
    e = { c, ox: padX * k, oy: asc * k, bytes: cw * ch * 4 };
    runs.set(key, e); runsBytes += e.bytes;
    while (runsBytes > RUNS_MAX && runs.size > 1) { const [k0, v0] = runs.entries().next().value; runs.delete(k0); runsBytes -= v0.bytes; }
  } else { runs.delete(key); runs.set(key, e); }
  const p = m.transformPoint ? m.transformPoint({ x: pen, y: base }) : { x: m.a * pen + m.e, y: m.d * base + m.f };
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(e.c, Math.round(p.x - e.ox), Math.round(p.y - e.oy)); ctx.restore();
  return true;
}

/** Battle-number style digits (g.num) in the serif: bold, with a dark outline, right / centre / left aligned. */
export function vectorNum(ctx, s, x, y, colour, big, align) {
  const size = big ? 15 : 9.5;
  ctx.save();
  ctx.font = `bold ${size}px ${SERIF}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = align === 'center' ? 'center' : align === 'right' ? 'right' : 'left';
  const by = y + (big ? 13 : 9);
  ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.28; ctx.strokeStyle = 'rgba(14,8,4,0.95)'; ctx.strokeText(s, x, by);
  ctx.fillStyle = colour; ctx.fillText(s, x, by);
  ctx.restore();
  return Math.ceil(s.length * size * 0.52) + 1;
}
