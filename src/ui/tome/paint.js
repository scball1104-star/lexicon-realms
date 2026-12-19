// Grand tome window primitives: smooth vector drawing in HUD px on a context whose transform carries the screen scale
// (the hi-res window layer, hires.js), so every edge, gradient and curve lands on device pixels. Values from theme.js.
//
//   vellum(ctx, x, y, w, h, o)       a parchment panel with the gilt rings (o.inset: a sunk pane, o.tip: tooltip tone)
//   leather(ctx, x, y, w, h, o)      the book cover (o.satchel: the bag's tan hide with stitching and brass rivets)
//   page(ctx, x, y, w, h, o)         an open book's page (o.side 'l' | 'r' | null: the gutter shade on the spine side)
//   button(ctx, x, y, w, h, tone, o) a leather or vellum button / tab
//   slot(ctx, x, y, w, h, rarity, o) a gilt-rimmed item well with the rarity ring and its shape cue
//   seal(ctx, cx, cy, r)             the wax seal of a close button, with an engraved cross
//   corner(ctx, x, y, s, flip)       the illuminated gilt corner flourish (prototype corner())
//   initial(ctx, ch, x, y, s)        an illuminated initial: gilt letter in a blue field with vines
//   rule(ctx, x, y, w)               a gilt rule with a lozenge in the middle
import { GILT, GILT_H, BRASS, WAX, VELLUM, VELLUM_TIP, PAGE, LEATHER, SATCHEL, RING, TAB, RARITY, SERIF, INK } from './theme.js';

const grad = (ctx, x0, y0, x1, y1, stops) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) g.addColorStop(o, c); return g; };
export const gilt = (ctx, x, y, w, h) => grad(ctx, x, y, x, y + h, GILT);
export const giltH = (ctx, x, y, w, h) => grad(ctx, x, y, x + w, y + h, GILT_H);

function rr(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
export { rr as roundRect };

// ---- grain: a small deterministic noise tile (the prototype's feTurbulence vellum and leather), drawn at device
// resolution (the pattern undoes the layer's scale) so it reads as paper fibre, not as blocks
const grains = new Map();
function grainTile(kind) {
  let c = grains.get(kind);
  if (c) return c;
  if (typeof document === 'undefined') return null;
  c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext && c.getContext('2d'), img = g && g.createImageData ? g.createImageData(128, 128) : null, d = img && img.data;
  if (!d) return null;   // no real canvas (Node tests): no grain
  const rgb = kind === 'leather' ? [20, 8, 0] : [92, 61, 26];
  const amt = kind === 'leather' ? 0.5 : 0.3;
  let s = kind === 'leather' ? 7 : 3;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  // value noise at two scales, so it has fibre and blotch
  const cell = (n) => { const a = []; for (let i = 0; i < n * n; i++) a.push(rnd()); return a; };
  const A = cell(16), B = cell(64);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const a = A[(y >> 3) * 16 + (x >> 3)], b = B[(y >> 1) * 64 + (x >> 1)], v = a * 0.45 + b * 0.55;
    const o = (y * 128 + x) * 4;
    d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2]; d[o + 3] = Math.round(255 * amt * Math.pow(v, 1.6));
  }
  g.putImageData(img, 0, 0);
  grains.set(kind, c);
  return c;
}
function grain(ctx, kind, alpha = 1) {
  const t = grainTile(kind);
  if (!t || !ctx.createPattern) return;
  const p = ctx.createPattern(t, 'repeat');
  if (!p) return;
  const m = ctx.getTransform ? (ctx.__realTf ? ctx.__realTf() : ctx.getTransform()) : null;
  if (m && p.setTransform && typeof DOMMatrix !== 'undefined') p.setTransform(new DOMMatrix([1 / (m.a || 1), 0, 0, 1 / (m.d || 1), 0, 0]));
  const pa = ctx.globalAlpha;
  ctx.globalAlpha = pa * alpha;
  ctx.fillStyle = p;
  ctx.fill();
  ctx.globalAlpha = pa;
}

/** The three rings every vellum panel carries (inset 1 / 3 / 4 px), then the warm inner shade. */
function rings(ctx, x, y, w, h, r, thin) {
  ctx.save();
  rr(ctx, x, y, w, h, r); ctx.clip();
  const lw = thin ? 0.5 : 1;
  ctx.lineWidth = lw * 2; ctx.strokeStyle = RING.dark; rr(ctx, x, y, w, h, r); ctx.stroke();
  if (!thin) {
    ctx.lineWidth = 1.2; ctx.strokeStyle = RING.gilt; rr(ctx, x + 1.6, y + 1.6, w - 3.2, h - 3.2, Math.max(0, r - 1.5)); ctx.stroke();
    ctx.lineWidth = 0.5; ctx.strokeStyle = RING.dark; rr(ctx, x + 2.5, y + 2.5, w - 5, h - 5, Math.max(0, r - 2.5)); ctx.stroke();
  }
  // inner glow (inset 0 0 22px rgba(110,70,20,.45)): four soft edges
  const e = Math.min(thin ? 5 : 9, w / 3, h / 3);
  for (const [gx0, gy0, gx1, gy1, rx, ry, rw, rh] of [[x, 0, x + e, 0, x, y, e, h], [x + w, 0, x + w - e, 0, x + w - e, y, e, h], [0, y, 0, y + e, x, y, w, e], [0, y + h, 0, y + h - e, x, y + h - e, w, e]]) {
    const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1); g.addColorStop(0, RING.glow); g.addColorStop(1, 'rgba(110,70,20,0)');
    ctx.fillStyle = g; ctx.fillRect(rx, ry, rw, rh);
  }
  ctx.restore();
}

// A soft shadow under a panel without shadowBlur (a blurred shadow over a 1080p layer every frame cost more than the
// whole window): a few widening translucent rounded rects, offset down.
function dropShadow(ctx, x, y, w, h, r, blur = 6, dy = 2, a = 0.55) {
  const n = 4;
  for (let i = n; i >= 1; i--) {
    const k = (blur * i) / n / 2;
    ctx.fillStyle = `rgba(0,0,0,${((a / n) * 0.9).toFixed(3)})`;
    rr(ctx, x - k + 0.5, y - k + dy + 0.5, w + 2 * k - 1, h + 2 * k - 1, r + k); ctx.fill();
  }
}

function vellumRaw(ctx, x, y, w, h, o = {}) {
  const r = o.r ?? (o.inset ? 2 : 3);
  if (!o.inset && !o.noShadow) dropShadow(ctx, x, y, w, h, r, o.tip ? 8 : 6, 2, 0.55);
  const tone = o.tip ? { top: VELLUM_TIP.top, mid: VELLUM_TIP.bot, bot: VELLUM_TIP.bot } : VELLUM;
  const g = ctx.createLinearGradient(x, y, x, y + h);
  if (o.inset) { g.addColorStop(0, '#e2cfa4'); g.addColorStop(1, '#d2b988'); }
  else { g.addColorStop(0, tone.top); g.addColorStop(0.6, tone.mid); g.addColorStop(1, tone.bot); }
  rr(ctx, x, y, w, h, r); ctx.fillStyle = g; ctx.fill();
  rr(ctx, x, y, w, h, r); grain(ctx, 'vellum', o.inset ? 0.7 : 1);
  if (o.tint) { rr(ctx, x, y, w, h, r); ctx.fillStyle = o.tint; ctx.fill(); }
  if (o.inset) {
    // a pane sunk into the page: a soft shade at the top and left, a hairline
    ctx.save(); rr(ctx, x, y, w, h, r); ctx.clip();
    const s = ctx.createLinearGradient(x, y, x, y + 4); s.addColorStop(0, 'rgba(80,50,15,0.35)'); s.addColorStop(1, 'rgba(80,50,15,0)');
    ctx.fillStyle = s; ctx.fillRect(x, y, w, 4);
    ctx.restore();
    ctx.lineWidth = 0.6; ctx.strokeStyle = 'rgba(107,74,26,0.75)'; rr(ctx, x + 0.3, y + 0.3, w - 0.6, h - 0.6, r); ctx.stroke();
    return;
  }
  rings(ctx, x, y, w, h, r, !!o.thin);
}

function leatherRaw(ctx, x, y, w, h, o = {}) {
  const r = o.r ?? 5;
  dropShadow(ctx, x, y, w, h, r, 8, 3, 0.65);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  if (o.satchel) { g.addColorStop(0, SATCHEL.top); g.addColorStop(0.45, SATCHEL.mid); g.addColorStop(1, SATCHEL.bot); }
  else { g.addColorStop(0, LEATHER.top); g.addColorStop(1, LEATHER.bot); }
  rr(ctx, x, y, w, h, r); ctx.fillStyle = g; ctx.fill();
  rr(ctx, x, y, w, h, r); grain(ctx, 'leather', 1);
  // a worn sheen across the top
  ctx.save(); rr(ctx, x, y, w, h, r); ctx.clip();
  const sh = ctx.createRadialGradient(x + w * 0.35, y, 2, x + w * 0.35, y, Math.max(w, h) * 0.7);
  sh.addColorStop(0, 'rgba(255,220,170,0.16)'); sh.addColorStop(1, 'rgba(255,220,170,0)');
  ctx.fillStyle = sh; ctx.fillRect(x, y, w, h);
  ctx.restore();
  // rings: dark, gilt (the book) or a stitch line (the satchel), dark
  ctx.lineWidth = 1.4; ctx.strokeStyle = LEATHER.ring; rr(ctx, x + 0.7, y + 0.7, w - 1.4, h - 1.4, r); ctx.stroke();
  if (o.satchel) {
    ctx.save(); ctx.setLineDash([2.2, 1.6]); ctx.lineWidth = 0.7; ctx.strokeStyle = SATCHEL.stitch;
    rr(ctx, x + 4, y + 4, w - 8, h - 8, Math.max(0, r - 3)); ctx.stroke(); ctx.restore();
    for (const [rx, ry] of [[x + 6.5, y + 6.5], [x + w - 6.5, y + 6.5], [x + 6.5, y + h - 6.5], [x + w - 6.5, y + h - 6.5]]) rivet(ctx, rx, ry, 2.6);
  } else {
    ctx.lineWidth = 1.1; ctx.strokeStyle = LEATHER.gilt; rr(ctx, x + 2.6, y + 2.6, w - 5.2, h - 5.2, Math.max(0, r - 2)); ctx.stroke();
    ctx.lineWidth = 0.6; ctx.strokeStyle = LEATHER.ring; rr(ctx, x + 3.6, y + 3.6, w - 7.2, h - 7.2, Math.max(0, r - 3)); ctx.stroke();
  }
}

/** A brass rivet (Satchel). */
export function rivet(ctx, cx, cy, rad) {
  const g = ctx.createRadialGradient(cx - rad * 0.35, cy - rad * 0.4, rad * 0.1, cx, cy, rad);
  for (const [o, c] of BRASS) g.addColorStop(o, c);
  ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = 0.5; ctx.strokeStyle = '#3a1a06'; ctx.stroke();
}

function pageRaw(ctx, x, y, w, h, o = {}) {
  // the page stack under the leaf (0 2px 0 #e9dcbc, 0 4px 0 #b9a074, 0 6px 0 #e9dcbc), shallow at this scale
  if (o.stack !== false) {
    const cols = PAGE.stack;
    for (let i = cols.length - 1; i >= 0; i--) { ctx.fillStyle = cols[i]; rr(ctx, x + 0.5, y + 1 + (i + 1) * 0.7, w - 1, h, 2); ctx.fill(); }
  }
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, PAGE.top); g.addColorStop(0.7, PAGE.mid); g.addColorStop(1, PAGE.bot);
  rr(ctx, x, y, w, h, 2); ctx.fillStyle = g; ctx.fill();
  rr(ctx, x, y, w, h, 2); grain(ctx, 'vellum', 0.8);
  if (o.tint) { rr(ctx, x, y, w, h, 2); ctx.fillStyle = o.tint; ctx.fill(); }
  ctx.save(); rr(ctx, x, y, w, h, 2); ctx.clip();
  // the gutter shade on the spine side (inset +-30px 0 30px -18px)
  const sides = o.side === 'l' ? ['r'] : o.side === 'r' ? ['l'] : [];
  for (const s of sides) {
    const e = Math.min(14, w / 3), gx0 = s === 'r' ? x + w : x, gx1 = s === 'r' ? x + w - e : x + e;
    const sg = ctx.createLinearGradient(gx0, 0, gx1, 0); sg.addColorStop(0, PAGE.fold); sg.addColorStop(1, 'rgba(80,50,15,0)');
    ctx.fillStyle = sg; ctx.fillRect(s === 'r' ? x + w - e : x, y, e, h);
  }
  ctx.restore();
  ctx.lineWidth = 0.5; ctx.strokeStyle = PAGE.edge; rr(ctx, x + 0.25, y + 0.25, w - 0.5, h - 0.5, 2); ctx.stroke();
}

/** tone: 'on' (lantern: the chosen tab, the main action), 'crimson', 'forest', 'violet', 'leather', 'vellum'. */
function buttonRaw(ctx, x, y, w, h, tone, o = {}) {
  const r = Math.min(3, h / 3);
  const T = {
    on: [TAB.onTop, TAB.onBot], leather: [TAB.top, TAB.bot], crimson: ['#7a1c18', '#3e0a08'], forest: ['#2f5a2a', '#15300f'],
    violet: ['#4a2a6a', '#22113a'],
  }[tone];
  if (!T) {
    // vellum: a raised paper button
    const g = ctx.createLinearGradient(x, y, x, y + h); g.addColorStop(0, '#f6eacb'); g.addColorStop(1, '#d6bf8e');
    rr(ctx, x, y, w, h, r); ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 0.8; ctx.strokeStyle = RING.dark; rr(ctx, x + 0.4, y + 0.4, w - 0.8, h - 0.8, r); ctx.stroke();
    ctx.lineWidth = 0.5; ctx.strokeStyle = 'rgba(233,200,115,0.9)'; rr(ctx, x + 1.3, y + 1.3, w - 2.6, h - 2.6, Math.max(0, r - 1)); ctx.stroke();
    return;
  }
  const g = ctx.createLinearGradient(x, y, x, y + h); g.addColorStop(0, T[0]); g.addColorStop(1, T[1]);
  rr(ctx, x, y, w, h, r); ctx.fillStyle = g; ctx.fill();
  rr(ctx, x, y, w, h, r); grain(ctx, 'leather', 0.6);
  // the top lit edge, then the gilt inset ring (box-shadow: inset 0 0 0 1px #c9a24e)
  ctx.save(); rr(ctx, x, y, w, h, r); ctx.clip();
  const sh = ctx.createLinearGradient(x, y, x, y + h * 0.5); sh.addColorStop(0, 'rgba(255,230,190,0.22)'); sh.addColorStop(1, 'rgba(255,230,190,0)');
  ctx.fillStyle = sh; ctx.fillRect(x, y, w, h * 0.5);
  ctx.restore();
  ctx.lineWidth = 0.8; ctx.strokeStyle = '#1a0804'; rr(ctx, x + 0.4, y + 0.4, w - 0.8, h - 0.8, r); ctx.stroke();
  ctx.lineWidth = tone === 'on' ? 0.9 : 0.6; ctx.strokeStyle = tone === 'on' ? '#e9c873' : LEATHER.gilt; rr(ctx, x + 1.3, y + 1.3, w - 2.6, h - 2.6, Math.max(0, r - 1)); ctx.stroke();
}

/** The item well: a gilt rim (.t1 .book .slot::before, --gilt) round a dark well; the rarity ring glows
 *  (0 0 0 2px var(--rc), 0 0 10px var(--rc)) and carries a shape too, so it reads without colour:
 *  magic corner ticks, rare corner studs, epic lozenges, legendary a gem on top, set chain links. */
function slotRaw(ctx, x, y, w, h, rarity, o = {}) {
  const r = Math.min(3, w / 6);
  if (!o.flat) { rr(ctx, x - 0.3, y + 0.7, w + 0.6, h + 0.6, r + 0.3); ctx.fillStyle = 'rgba(60,30,5,0.45)'; ctx.fill(); }
  rr(ctx, x, y, w, h, r); ctx.fillStyle = gilt(ctx, x, y, w, h); ctx.fill();
  ctx.lineWidth = 0.4; ctx.strokeStyle = '#5a3c10'; rr(ctx, x + 0.2, y + 0.2, w - 0.4, h - 0.4, r); ctx.stroke();
  const b = Math.max(1.2, Math.min(2, w / 12));
  const wg = ctx.createRadialGradient(x + w / 2, y + h * 0.4, 1, x + w / 2, y + h / 2, Math.max(w, h) * 0.75);
  wg.addColorStop(0, o.empty ? '#3a2a1c' : '#3e2c1e'); wg.addColorStop(1, '#120a06');
  rr(ctx, x + b, y + b, w - 2 * b, h - 2 * b, Math.max(0, r - 1)); ctx.fillStyle = wg; ctx.fill();
  if (o.empty) { ctx.globalAlpha = 1; }
  ctx.lineWidth = 0.5; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; rr(ctx, x + b, y + b, w - 2 * b, h - 2 * b, Math.max(0, r - 1)); ctx.stroke();
}

/** The rarity ring and its shape, drawn over the icon. */
export function rarityRing(ctx, x, y, w, h, rarity) {
  if (!rarity || rarity === 'common') return;
  const col = RARITY[rarity] || RARITY.common;
  const b = Math.max(1.2, Math.min(2, w / 12)), ix = x + b, iy = y + b, iw = w - 2 * b, ih = h - 2 * b;
  if (rarity !== 'junk') {
    // the glow: a wide faint stroke inside the ring (no shadowBlur: cheap at 1080p)
    ctx.save(); ctx.globalAlpha *= rarity === 'magic' || rarity === 'uncommon' ? 0.28 : 0.4;
    ctx.lineWidth = 3; ctx.strokeStyle = col; rr(ctx, ix + 1.5, iy + 1.5, iw - 3, ih - 3, 1.5); ctx.stroke();
    ctx.restore();
  }
  ctx.lineWidth = rarity === 'junk' ? 0.7 : 1.1; ctx.strokeStyle = col;
  rr(ctx, ix + 0.6, iy + 0.6, iw - 1.2, ih - 1.2, 1.5); ctx.stroke();
  ctx.fillStyle = col; ctx.strokeStyle = '#120a06'; ctx.lineWidth = 0.5;
  const cs = [[ix, iy], [ix + iw, iy], [ix, iy + ih], [ix + iw, iy + ih]];
  if (rarity === 'magic' || rarity === 'uncommon') {
    for (const [cx, cy] of cs) { const sx = cx === ix ? 1 : -1, sy = cy === iy ? 1 : -1; ctx.beginPath(); ctx.moveTo(cx, cy + sy * 4); ctx.lineTo(cx, cy); ctx.lineTo(cx + sx * 4, cy); ctx.lineWidth = 1.2; ctx.strokeStyle = col; ctx.stroke(); }
  } else if (rarity === 'rare') {
    for (const [cx, cy] of cs) { ctx.beginPath(); ctx.arc(cx + (cx === ix ? 1.5 : -1.5), cy + (cy === iy ? 1.5 : -1.5), 1.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  } else if (rarity === 'epic') {
    for (const [cx, cy] of cs) { ctx.beginPath(); ctx.moveTo(cx, cy - 2.4); ctx.lineTo(cx + 2.4, cy); ctx.lineTo(cx, cy + 2.4); ctx.lineTo(cx - 2.4, cy); ctx.closePath(); ctx.fill(); ctx.stroke(); }
  } else if (rarity === 'legendary') {
    const gx = x + w / 2, gy = y + 0.5;
    ctx.beginPath(); ctx.moveTo(gx, gy - 2.5); ctx.lineTo(gx + 2.8, gy); ctx.lineTo(gx, gy + 2.5); ctx.lineTo(gx - 2.8, gy); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (const [cx, cy] of cs) { ctx.fillRect(cx - 1.2, cy - 1.2, 2.4, 2.4); ctx.strokeRect(cx - 1.2, cy - 1.2, 2.4, 2.4); }
  } else if (rarity === 'set') {
    for (const [cx, cy, vert] of [[x + w / 2, y + 0.6, 0], [x + w / 2, y + h - 0.6, 0], [x + 0.6, y + h / 2, 1], [x + w - 0.6, y + h / 2, 1]]) {
      ctx.beginPath(); ctx.ellipse(cx, cy, vert ? 1.4 : 2.6, vert ? 2.6 : 1.4, 0, 0, Math.PI * 2); ctx.lineWidth = 1; ctx.strokeStyle = col; ctx.stroke();
    }
  }
}

function sealPath(ctx, cx, cy, r) {
  const n = 22;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, rr2 = r + (Math.sin(i * 2.7) * 2.2 + Math.cos(i * 1.3) * 1.6) * (r / 36);
    const px = cx + Math.cos(a) * rr2, py = cy + Math.sin(a) * rr2;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}
/** The wax seal (prototype seal()): a lumpy disc, an inner ring, a gleam; `mark` 'x' engraves the close cross. */
function sealRaw(ctx, cx, cy, r, o = {}) {
  ctx.save();
  sealPath(ctx, cx, cy + 0.8, r + 0.4); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill();
  const g = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.3, r * 0.05, cx, cy, r * 1.1);
  for (const [o2, c] of WAX) g.addColorStop(o2, c);
  if (o.hot) { g.addColorStop(0, '#ff7a6a'); }
  sealPath(ctx, cx, cy, r); ctx.fillStyle = g; ctx.fill();
  ctx.restore();
  sealPath(ctx, cx, cy, r); ctx.lineWidth = 0.4; ctx.strokeStyle = '#3a0404'; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.lineWidth = Math.max(0.5, r * 0.08); ctx.strokeStyle = 'rgba(255,138,122,0.35)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2); ctx.lineWidth = 0.4; ctx.strokeStyle = 'rgba(58,4,4,0.5)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.62, Math.PI * 1.15, Math.PI * 1.55); ctx.lineWidth = Math.max(0.6, r * 0.1); ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.32)'; ctx.stroke(); ctx.lineCap = 'butt';
  if (o.mark === 'x') {
    const k = r * 0.36;
    ctx.lineCap = 'round';
    for (const [col, dy, lw] of [['rgba(255,150,130,0.45)', 0.5, r * 0.2], ['#4a0606', 0, r * 0.17]]) {
      ctx.beginPath(); ctx.moveTo(cx - k, cy - k + dy); ctx.lineTo(cx + k, cy + k + dy); ctx.moveTo(cx + k, cy - k + dy); ctx.lineTo(cx - k, cy + k + dy);
      ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }
}

/** The prototype's corner flourish (a 200 px design) at size s, flipped with fx / fy (+-1). */
function cornerRaw(ctx, x, y, s, fx = 1, fy = 1) {
  ctx.save();
  ctx.translate(x, y); ctx.scale((s / 200) * fx, (s / 200) * fy);
  const gh = giltH(ctx, 0, 0, 200, 200), gv = gilt(ctx, 0, 0, 200, 200);
  ctx.lineCap = 'round'; ctx.strokeStyle = gh;
  if (typeof Path2D === 'undefined') { ctx.restore(); return; }   // Node tests: no Path2D
  const P = (d, lw) => { ctx.lineWidth = lw; ctx.stroke(new Path2D(d)); };
  P('M8 120 V46 Q8 8 46 8 H120', 5);
  P('M18 112 V54 Q18 18 54 18 H112', 1.8);
  P('M46 8 C52 30 34 42 46 58 C58 74 84 62 78 44 C74 32 60 36 64 46', 3.4);
  P('M8 46 C30 52 42 34 58 46 C74 58 62 84 44 78 C32 74 36 60 46 64', 3.4);
  ctx.fillStyle = gv; ctx.strokeStyle = '#3a2406'; ctx.lineWidth = 1;
  for (const d of ['M88 38 c2 -8 10 -10 14 -6 c-6 2 -10 4 -14 6z', 'M38 88 c-8 2 -10 10 -6 14 c2 -6 4 -10 6 -14z']) { const p = new Path2D(d); ctx.fill(p); ctx.stroke(p); }
  ctx.beginPath(); ctx.arc(18, 18, 12, 0, Math.PI * 2); ctx.fillStyle = gv; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(18, 18, 6.5, 0, Math.PI * 2); ctx.fillStyle = '#a8141c'; ctx.fill(); ctx.strokeStyle = '#3a0606'; ctx.stroke();
  ctx.beginPath(); ctx.arc(16, 16, 2.2, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fill();
  ctx.restore();
}

/** An illuminated initial: the letter in gilt on a blue field with gilt vines, in a gilt square (prototype initial()). */
function initialRaw(ctx, ch, x, y, s, tint = 'blue') {
  const T = { blue: ['#2c4fa8', '#0f1f52'], red: ['#8a1c1c', '#3a0606'], green: ['#2f7a3a', '#0e2e14'] }[tint] || ['#2c4fa8', '#0f1f52'];
  ctx.save();
  const f = ctx.createRadialGradient(x + s * 0.4, y + s * 0.35, 0, x + s * 0.5, y + s * 0.5, s * 0.8);
  f.addColorStop(0, T[0]); f.addColorStop(1, T[1]);
  rr(ctx, x, y, s, s, s * 0.07); ctx.fillStyle = f; ctx.fill();
  ctx.save(); rr(ctx, x, y, s, s, s * 0.07); ctx.clip();
  ctx.strokeStyle = 'rgba(233,200,115,0.55)'; ctx.lineWidth = s * 0.018;
  ctx.beginPath(); ctx.moveTo(x + s * 0.08, y + s * 0.88); ctx.bezierCurveTo(x + s * 0.2, y + s * 0.7, x + s * 0.1, y + s * 0.56, x + s * 0.26, y + s * 0.46); ctx.bezierCurveTo(x + s * 0.38, y + s * 0.38, x + s * 0.3, y + s * 0.22, x + s * 0.46, y + s * 0.14); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + s * 0.92, y + s * 0.12); ctx.bezierCurveTo(x + s * 0.8, y + s * 0.3, x + s * 0.9, y + s * 0.44, x + s * 0.74, y + s * 0.54); ctx.bezierCurveTo(x + s * 0.62, y + s * 0.62, x + s * 0.7, y + s * 0.78, x + s * 0.54, y + s * 0.86); ctx.stroke();
  ctx.fillStyle = 'rgba(233,200,115,0.6)';
  for (const [cx, cy] of [[0.26, 0.46], [0.74, 0.54]]) { ctx.beginPath(); ctx.arc(x + s * cx, y + s * cy, s * 0.03, 0, Math.PI * 2); ctx.fill(); }
  // vignette
  const v = ctx.createRadialGradient(x + s / 2, y + s / 2, s * 0.3, x + s / 2, y + s / 2, s * 0.72);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)'); ctx.fillStyle = v; ctx.fillRect(x, y, s, s);
  ctx.restore();
  ctx.font = `${Math.round(s * 0.78 * 10) / 10}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const ly = y + s * 0.77;
  ctx.lineWidth = s * 0.05; ctx.strokeStyle = '#2a1406'; ctx.lineJoin = 'round'; ctx.strokeText(ch, x + s / 2, ly);
  ctx.fillStyle = gilt(ctx, x, y + s * 0.15, s, s * 0.65); ctx.fillText(ch, x + s / 2, ly);
  ctx.lineWidth = Math.max(0.8, s * 0.06); ctx.strokeStyle = giltH(ctx, x, y, s, s); rr(ctx, x + s * 0.03, y + s * 0.03, s * 0.94, s * 0.94, s * 0.06); ctx.stroke();
  ctx.lineWidth = 0.4; ctx.strokeStyle = '#2a1406'; rr(ctx, x + s * 0.09, y + s * 0.09, s * 0.82, s * 0.82, s * 0.03); ctx.stroke();
  ctx.restore();
}

/** A gilt rule across a panel with a lozenge in the middle (the header rule under a window title). */
export function rule(ctx, x, y, w, o = {}) {
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  const c = o.ink ? 'rgba(107,74,26,' : 'rgba(233,200,115,';
  g.addColorStop(0, c + '0)'); g.addColorStop(0.15, c + '0.85)'); g.addColorStop(0.85, c + '0.85)'); g.addColorStop(1, c + '0)');
  ctx.fillStyle = g; ctx.fillRect(x, y - 0.35, w, 0.7);
  if (o.lozenge !== false) {
    const mx = x + w / 2;
    ctx.beginPath(); ctx.moveTo(mx, y - 2.2); ctx.lineTo(mx + 3, y); ctx.lineTo(mx, y + 2.2); ctx.lineTo(mx - 3, y); ctx.closePath();
    ctx.fillStyle = gilt(ctx, mx - 3, y - 2.2, 6, 4.4); ctx.fill(); ctx.lineWidth = 0.4; ctx.strokeStyle = '#3a2406'; ctx.stroke();
  }
}

/** Shared ink colours for callers that draw text on vellum. */
export const ink = INK;

// ---------------------------------------------------------------- bitmap cache
// Each piece is drawn once per size and screen scale into its own canvas at device pixels, then laid down with one
// drawImage on a whole device pixel. A window full of gradients, grain, rings and curves cost a 1080p frame about a
// third of its time when drawn fresh every frame (wintome lane, Intel UHD 630); cached it is a few blits.
const bmp = new Map();
let bmpBytes = 0;
const BMP_MAX = 96 * 1024 * 1024;
const DM = (v) => (typeof DOMMatrix !== 'undefined' ? new DOMMatrix(v) : { a: v[0], b: v[1], c: v[2], d: v[3], e: v[4], f: v[5], transformPoint: (p) => ({ x: v[0] * p.x + v[4], y: v[3] * p.y + v[5] }) });
/** Draw `draw(c, x, y)` through the cache: the piece covers (x, y, w, h) in HUD px plus `pad` all round. */
export function cached(ctx, key, x, y, w, h, pad, draw) {
  const m = ctx.__realTf ? ctx.__realTf() : null;
  if (!m || typeof document === 'undefined' || m.b || m.c || !(m.a > 0)) { draw(ctx, x, y); return; }
  const k = m.a, full = `${key}|${k}`;
  let e = bmp.get(full);
  if (!e) {
    const cw = Math.ceil((w + 2 * pad) * k) + 1, ch = Math.ceil((h + 2 * pad) * k) + 1;
    if (cw * ch > 6e6 || cw <= 0 || ch <= 0) { draw(ctx, x, y); return; }
    let c, g;
    try { c = document.createElement('canvas'); c.width = cw; c.height = ch; g = c.getContext('2d'); } catch { g = null; }
    if (!g || typeof g.setTransform !== 'function' || typeof g.fill !== 'function') { draw(ctx, x, y); return; }
    const T = [k, 0, 0, k, pad * k, pad * k];
    g.setTransform(T[0], T[1], T[2], T[3], T[4], T[5]); g.__realTf = () => DM(T); g.imageSmoothingEnabled = false;
    draw(g, 0, 0);
    e = { c, bytes: cw * ch * 4 };
    bmp.set(full, e); bmpBytes += e.bytes;
    while (bmpBytes > BMP_MAX && bmp.size > 1) { const [k0, v0] = bmp.entries().next().value; bmp.delete(k0); bmpBytes -= v0.bytes; }
  } else { bmp.delete(full); bmp.set(full, e); }
  const dx = Math.round(m.a * (x - pad) + m.e), dy = Math.round(m.d * (y - pad) + m.f);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(e.c, dx, dy); ctx.restore();
}
const r2 = (v) => Math.round(v * 100) / 100;
export function vellum(ctx, x, y, w, h, o = {}) {
  cached(ctx, `v|${r2(w)}|${r2(h)}|${o.inset ? 1 : 0}${o.tip ? 1 : 0}${o.thin ? 1 : 0}${o.noShadow ? 1 : 0}|${o.tint || ''}|${o.r ?? ''}`, x, y, w, h, 8, (c, cx, cy) => vellumRaw(c, cx, cy, w, h, o));
}
export function leather(ctx, x, y, w, h, o = {}) {
  cached(ctx, `l|${r2(w)}|${r2(h)}|${o.satchel ? 1 : 0}|${o.r ?? ''}`, x, y, w, h, 10, (c, cx, cy) => leatherRaw(c, cx, cy, w, h, o));
}
export function page(ctx, x, y, w, h, o = {}) {
  cached(ctx, `p|${r2(w)}|${r2(h)}|${o.side || ''}|${o.tint || ''}|${o.stack === false ? 0 : 1}`, x, y, w, h, 4, (c, cx, cy) => pageRaw(c, cx, cy, w, h, o));
}
export function button(ctx, x, y, w, h, tone, o = {}) {
  cached(ctx, `b|${r2(w)}|${r2(h)}|${tone}`, x, y, w, h, 2, (c, cx, cy) => buttonRaw(c, cx, cy, w, h, tone, o));
}
export function slot(ctx, x, y, w, h, rarity, o = {}) {
  cached(ctx, `s|${r2(w)}|${r2(h)}|${o.empty ? 1 : 0}${o.flat ? 1 : 0}`, x, y, w, h, 2, (c, cx, cy) => slotRaw(c, cx, cy, w, h, rarity, o));
}
export function seal(ctx, cx, cy, r, o = {}) {
  const b = r + 3;
  cached(ctx, `se|${r2(r)}|${o.mark || ''}|${o.hot ? 1 : 0}`, cx - b, cy - b, 2 * b, 2 * b, 1, (c, x, y) => sealRaw(c, x + b, y + b, r, o));
}
export function corner(ctx, x, y, s, fx = 1, fy = 1) {
  const bx = fx > 0 ? x : x - s, by = fy > 0 ? y : y - s;
  cached(ctx, `c|${r2(s)}|${fx}|${fy}`, bx, by, s, s, 3, (c, cx, cy) => cornerRaw(c, fx > 0 ? cx : cx + s, fy > 0 ? cy : cy + s, s, fx, fy));
}
/** 'F' once the repo serif has loaded (a piece baked with a fallback face is baked again after). */
let serifOk = false;
export function fontTag() {
  if (serifOk) return 'F';
  try { serifOk = typeof document !== 'undefined' && !!document.fonts && document.fonts.check('12px "LR Map Serif"') && document.fonts.status === 'loaded'; } catch { serifOk = false; }
  return serifOk ? 'F' : 'f';
}
export function initial(ctx, ch, x, y, s, tint = 'blue') {
  cached(ctx, `i|${ch}|${r2(s)}|${tint}|${fontTag()}`, x, y, s, s, 2, (c, cx, cy) => initialRaw(c, ch, cx, cy, s, tint));
}
