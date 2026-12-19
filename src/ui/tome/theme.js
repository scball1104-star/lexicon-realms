// Grand tome theme (hudgrand, 2026-12-18): the palette, fonts and ornament primitives of the approved HUD prototype
// (D:\LQOnline\hudproto\index.html, option 1 "Grand tome"). Smooth, full device resolution: the caller sets the
// transform (the HUD painter scales so 1 unit = 1 design px, a css px of the prototype), and everything here draws in
// those units. No imports from HUD files, so the window lane (wintome) can share the same values.

export const PAL = {
  ink: '#2a1a0e', inkTitle: '#3a1608', inkRed: '#5a0f0a', inkSub: '#6a4a26', inkGold: '#8a6a20', inkBrown: '#4a3014',
  initialBlue: '#1f3d8a',
  edgeDark: '#6b4a1a', edgeGilt: '#e9c873', giltLight: '#fff1b8', gilt: '#d9b45a', giltDeep: '#8d6420', giltMid: '#c9a24e',
  cream: '#f3ead6', creamGold: '#e9cf8a', creamText: '#f1e2bd',
  leather: '#6a2416', leatherDark: '#3a120a', leatherEdge: '#2a0c06',
  ribbon: '#8a1c1c', ribbonDark: '#5a0e10', ribbonText: '#f8e6b0',
  vellum: ['#f1e3bf', '#d9c393', '#c6ac78'],
  hp: ['#ff6b57', '#c51d22', '#7b0a12'],
  hpOrb: ['#ff5f4a', '#b8141c', '#4a0408', '#e0303a', '#ff8a70'],
  res: {
    mana: ['#7fb0ff', '#2f62d4', '#172f78'], resolve: ['#7fb0ff', '#2f62d4', '#172f78'],
    focus: ['#ffd27a', '#d98a1c', '#6a3a06'], energy: ['#ffe58a', '#d8b21c', '#6a5206'], rage: ['#ff8a5a', '#c8401c', '#5a1406'],
    ink: ['#7ae8f0', '#1f9aa8', '#0a3a44'], default: ['#7fb0ff', '#2f62d4', '#172f78'],
  },
  resOrb: {
    mana: ['#6aa6ff', '#2350c4', '#0a1850', '#3a6ae0', '#9cc4ff'], resolve: ['#6aa6ff', '#2350c4', '#0a1850', '#3a6ae0', '#9cc4ff'],
    focus: ['#ffc860', '#c87a10', '#4a2604', '#e09a28', '#ffdc9a'], energy: ['#ffe070', '#c8a010', '#4a3a04', '#e0c028', '#fff0a8'],
    rage: ['#ff7a4a', '#b8341c', '#4a0e04', '#e04a28', '#ffa080'], ink: ['#6ae0ea', '#16909e', '#04303a', '#28b0c0', '#a0f4fa'],
    default: ['#6aa6ff', '#2350c4', '#0a1850', '#3a6ae0', '#9cc4ff'],
  },
  xp: ['#e9b4ff', '#9a4fd8', '#4e1f80'], rest: 'rgba(120,160,255,0.45)',
  cast: ['#d0a0ff', '#7a3ccc', '#3e1874'],
  school: { fire: '255,110,60', poison: '130,235,90', nature: '130,235,90', shadow: '190,130,255', ink: '80,230,240', arcane: '190,130,255',
    frost: '120,200,255', holy: '255,226,150', physical: '255,236,190', default: '255,214,120' },
  schoolBg: {
    fire: ['#ffb36b', '#d8401e', '#5a0d08', '#2a0604'], poison: ['#c8ff8a', '#4aa82c', '#123a0c', '#061a04'],
    shadow: ['#e2b8ff', '#7a3ccc', '#26104a', '#0e0420'], ink: ['#b8fbff', '#1fa2b8', '#0a2e44', '#041422'],
    physical: ['#e8e0d0', '#8a7a66', '#2e261e', '#14100c'], gold: ['#fff0b0', '#c8902a', '#4a2a08', '#1e1004'],
  },
  rarity: { junk: '#8e8997', common: '#e8e8e8', magic: '#6f8cff', uncommon: '#6f8cff', rare: '#ffd34d', epic: '#b45cff', legendary: '#ff8a2a', set: '#3cdc6a' },
  rarityInk: { junk: '#5a5560', common: '#2a1a0e', magic: '#1f3d9a', uncommon: '#1f3d9a', rare: '#8a6200', epic: '#7a1fc0', legendary: '#a04a00', set: '#1d6a1d' },
  chat: { party: '#8fc6ff', general: '#f1dfb3', system: '#ffd86a', combat: '#c6bca8', say: '#ffffff', loot: '#9be08a', red: '#ff8a7a', xp: '#d9a8ff', heal: '#9be08a' },
};

export const FONTS = {
  serif: '"LR Map Serif", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
  body: '"Palatino Linotype", "Book Antiqua", Palatino, Constantia, Georgia, serif',
};

let fontState = 0, fontVer = 0, fontPromise = null;
/** Load the repo serif (assets/fonts, a STIX subset under the SIL OFL) once. Resolves when loaded or failed. */
export function loadFonts() {
  if (fontPromise) return fontPromise;
  fontState = 1;
  try {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) { fontState = 2; fontPromise = Promise.resolve(false); return fontPromise; }
    const at = (f) => new URL(`../../../assets/fonts/${f}`, import.meta.url).href;
    const faces = [new FontFace('LR Map Serif', `url(${at('lr_map_serif.woff')})`, { style: 'normal' }),
      new FontFace('LR Map Serif', `url(${at('lr_map_serif_italic.woff')})`, { style: 'italic' })];
    fontPromise = Promise.all(faces.map((f) => f.load().then((ff) => document.fonts.add(ff)))).then(() => true, () => false)
      .then((ok) => { fontState = 2; fontVer++; return ok; });
  } catch { fontState = 2; fontPromise = Promise.resolve(false); }
  return fontPromise;
}
export const fontsVersion = () => fontVer;
export const fontsReady = () => fontState === 2;

const fontMemo = new Map();
/** A ctx.font string: px in the current units. */
export function font(px, { serif = false, italic = false, bold = false } = {}) {
  const k = `${px}|${serif}|${italic}|${bold}`;
  let f = fontMemo.get(k);
  if (!f) { f = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${Math.round(px * 100) / 100}px ${serif ? FONTS.serif : FONTS.body}`; fontMemo.set(k, f); }
  return f;
}

export function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

/** Rounded rect path. r: a number or [tl, tr, br, bl]. */
export function rr(ctx, x, y, w, h, r = 0) {
  const [a, b, c, d] = Array.isArray(r) ? r : [r, r, r, r];
  ctx.beginPath();
  ctx.moveTo(x + a, y);
  ctx.lineTo(x + w - b, y); if (b) ctx.arcTo(x + w, y, x + w, y + b, b); else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - c); if (c) ctx.arcTo(x + w, y + h, x + w - c, y + h, c); else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + d, y + h); if (d) ctx.arcTo(x, y + h, x, y + h - d, d); else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + a); if (a) ctx.arcTo(x, y, x + a, y, a); else ctx.lineTo(x, y);
  ctx.closePath();
}

/** The vertical gilt (prototype gGold): pale, gold, a dark band, gold, pale. */
export function gilt(ctx, x0, y0, x1, y1) {
  const gr = ctx.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, '#fff1b8'); gr.addColorStop(0.4, '#e2b85a'); gr.addColorStop(0.55, '#8d6420'); gr.addColorStop(0.75, '#c99a3e'); gr.addColorStop(1, '#f5d987');
  return gr;
}
/** The diagonal gilt (prototype gGoldH) across a box. */
export function giltDiag(ctx, x, y, w, h) {
  const gr = ctx.createLinearGradient(x, y, x + w, y + h);
  gr.addColorStop(0, '#fff1b8'); gr.addColorStop(0.35, '#d9ad4e'); gr.addColorStop(0.6, '#7a5418'); gr.addColorStop(1, '#f0cf7a');
  return gr;
}

// ---- grain: a small deterministic value noise tile (two octaves), tinted per kind
const grains = new Map();
export function grain(kind = 'vellum') {
  if (grains.has(kind)) return grains.get(kind);
  const N = 128, c = makeCanvas(N, N);
  if (!c) { grains.set(kind, null); return null; }
  const g = c.getContext('2d');
  if (!g || !g.createImageData) { grains.set(kind, null); return null; }
  const im = g.createImageData(N, N);
  let seed = kind === 'leather' ? 91 : kind === 'vellumDark' ? 57 : 23;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const lat = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
  const L1 = lat(16), L2 = lat(64);
  const sample = (L, n, x, y) => {
    const fx = (x / N) * n, fy = (y / N) * n, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const at = (i, j) => L[((j + n) % n) * n + ((i + n) % n)];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
  };
  const [r, gg, b, amax] = kind === 'leather' ? [20, 8, 0, 0.55] : kind === 'vellumDark' ? [150, 125, 90, 0.1] : [92, 60, 26, 0.3];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = 0.55 * sample(L1, 16, x, y) + 0.45 * sample(L2, 64, x, y);
    const a = Math.max(0, (v - 0.35) / 0.65) * amax;
    const o = (y * N + x) * 4;
    im.data[o] = r; im.data[o + 1] = gg; im.data[o + 2] = b; im.data[o + 3] = Math.round(a * 255);
  }
  g.putImageData(im, 0, 0);
  grains.set(kind, c);
  return c;
}
function grainFill(ctx, kind) {
  const c = grain(kind);
  if (!c || !ctx.createPattern) return null;
  return ctx.createPattern(c, 'repeat');
}

/** A vellum panel: gradient, grain, a soft burn round the inside edge. Fills the rounded rect; no edge. */
export function parchment(ctx, x, y, w, h, r = 0, { top = '#f1e3bf', mid = '#d9c393', bottom = '#c6ac78', alpha = 1, burn = 22, grainOn = true } = {}) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  rr(ctx, x, y, w, h, r);
  const gr = ctx.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, top); gr.addColorStop(0.6, mid); gr.addColorStop(1, bottom);
  ctx.fillStyle = gr; ctx.fill();
  ctx.clip();
  if (grainOn) { const p = grainFill(ctx, 'vellum'); if (p) { ctx.fillStyle = p; ctx.fillRect(x, y, w, h); } }
  if (burn > 0) {
    // the inset glow of the prototype (inset 0 0 22px rgba(110,70,20,.45)): four soft edges
    const b = Math.min(burn, w / 2, h / 2), c0 = 'rgba(110,70,20,0.38)', c1 = 'rgba(110,70,20,0)';
    const side = (x0, y0, x1, y1, rx, ry, rw, rh) => { const g2 = ctx.createLinearGradient(x0, y0, x1, y1); g2.addColorStop(0, c0); g2.addColorStop(1, c1); ctx.fillStyle = g2; ctx.fillRect(rx, ry, rw, rh); };
    side(0, y, 0, y + b, x, y, w, b); side(0, y + h, 0, y + h - b, x, y + h - b, w, b);
    side(x, 0, x + b, 0, x, y, b, h); side(x + w, 0, x + w - b, 0, x + w - b, y, b, h);
  }
  ctx.restore();
}

/** A leather panel (the book cover, the chat tabs): a dark red-brown gradient with a heavy grain. */
export function leather(ctx, x, y, w, h, r = 0, { top = '#6a2416', bottom = '#3a120a', alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  rr(ctx, x, y, w, h, r);
  const gr = ctx.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, top); gr.addColorStop(1, bottom);
  ctx.fillStyle = gr; ctx.fill();
  ctx.clip();
  const p = grainFill(ctx, 'leather');
  if (p) { ctx.fillStyle = p; ctx.fillRect(x, y, w, h); }
  ctx.restore();
}

/** The gilt edge of a panel: inset rings dark 1, gilt 2, dark 1 (prototype: inset 0 0 0 1px #6b4a1a, 3px #e9c873, 4px #6b4a1a). */
export function giltEdge(ctx, x, y, w, h, r = 0, { dark = '#6b4a1a', light = '#e9c873', thin = false } = {}) {
  ctx.save();
  const ring = (d, lw, col) => { rr(ctx, x + d, y + d, w - 2 * d, h - 2 * d, Array.isArray(r) ? r.map((v) => Math.max(0, v - d)) : Math.max(0, r - d)); ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.stroke(); };
  if (thin) { ring(0.5, 1, dark); ring(1.5, 1, light); }
  else { ring(0.5, 1, dark); ring(2, 2, light); ring(3.5, 1, dark); }
  ctx.restore();
}

/** Run fn(ctx) with a drop shadow (blur and offset in device px are scaled by the caller's transform: pass `scale`). */
export function shadowed(ctx, fn, { blur = 12, dy = 4, color = 'rgba(0,0,0,0.55)', scale = 1 } = {}) {
  ctx.save();
  ctx.shadowColor = color; ctx.shadowBlur = blur * scale; ctx.shadowOffsetY = dy * scale; ctx.shadowOffsetX = 0;
  try { fn(ctx); } finally { ctx.restore(); }
}

/** Text with an outline painted under it (the prototype's paint-order: stroke fill). */
export function inkText(ctx, s, x, y, { fill = '#fff', stroke = 'rgba(0,0,0,0.85)', width = 3, align = 'left', base = 'alphabetic' } = {}) {
  ctx.textAlign = align; ctx.textBaseline = base;
  if (width > 0) { ctx.lineJoin = 'round'; ctx.miterLimit = 2; ctx.lineWidth = width; ctx.strokeStyle = stroke; ctx.strokeText(s, x, y); }
  ctx.fillStyle = fill; ctx.fillText(s, x, y);
}

/** Text that may wear a soft shadow (text-shadow 0 1px 2px #000). */
export function shadowText(ctx, s, x, y, { fill = '#f3ead6', align = 'left', base = 'alphabetic', blur = 2, dy = 1, color = 'rgba(0,0,0,0.9)', scale = 1 } = {}) {
  ctx.save();
  ctx.textAlign = align; ctx.textBaseline = base;
  ctx.shadowColor = color; ctx.shadowBlur = blur * scale; ctx.shadowOffsetY = dy * scale;
  ctx.fillStyle = fill; ctx.fillText(s, x, y);
  ctx.restore();
}

/** s cut with "..." to fit maxW at the current ctx.font. */
export function fit(ctx, s, maxW) {
  s = String(s == null ? '' : s);
  if (!ctx.measureText || ctx.measureText(s).width <= maxW) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(s.slice(0, mid) + '...').width <= maxW) lo = mid; else hi = mid - 1; }
  return s.slice(0, lo).trimEnd() + '...';
}

/** Word wrap at the current ctx.font. */
export function wrapText(ctx, s, maxW) {
  const out = [];
  for (const para of String(s || '').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (line && ctx.measureText(t).width > maxW) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}
