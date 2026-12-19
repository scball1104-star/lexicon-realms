// Grand tome theme values (Scott chose the "Grand tome" HUD prototype on 2026-12-18: D:\LQOnline\hudproto\index.html
// option 1). Every colour and gradient stop here is copied from that prototype's CSS and SVG defs, so the windows and
// the HUD (the hudgrand lane keeps its own copy of this file) read as one book. Kept small and self-contained: the
// integrator dedupes the two copies at merge.
//
// Pure data and two tiny helpers: no canvas, so Node tests read it.

/** The repo's own serif (assets/fonts/lr_map_serif.woff, STIX subset, SIL OFL 1.1), then the prototype's fallbacks. */
export const SERIF = '"LR Map Serif", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';
export const BODY = '"Palatino Linotype", "Book Antiqua", Palatino, Constantia, Georgia, serif';

/** --gilt (vertical) and gGold: the gilt on frames, slot rims and seals. [offset, colour] stops. */
export const GILT = [[0, '#fff1b8'], [0.38, '#e2b85a'], [0.52, '#8d6420'], [0.7, '#c99a3e'], [1, '#f5d987']];
/** gGoldH: the diagonal gilt of corner flourishes and rims. */
export const GILT_H = [[0, '#fff1b8'], [0.35, '#d9ad4e'], [0.6, '#7a5418'], [1, '#f0cf7a']];
/** brass (Satchel rivets and buckles). */
export const BRASS = [[0, '#fff1b8'], [0.4, '#c99a3e'], [0.7, '#7a5418'], [1, '#d8b060']];
/** wax (the seal on a close button). */
export const WAX = [[0, '#e2554a'], [0.45, '#a81c1c'], [1, '#4a0606']];

/** Vellum pages (.t1 .q, .pf .pfb, .tf .tfb, #tip). */
export const VELLUM = { top: '#f3e6c4', mid: '#dcc697', bot: '#c9ae7a' };
export const VELLUM_TIP = { top: '#f6ebcf', bot: '#e0cca0' };
/** The book's pages (.t1 .book .pg). */
export const PAGE = { top: '#f6eacb', mid: '#e1cda0', bot: '#cdb27e', fold: 'rgba(80,50,15,0.55)', edge: '#8a6a30', stack: ['#e9dcbc', '#b9a074', '#e9dcbc'] };
/** The book's leather cover (.t1 .book .cover) and the chat's dark glass. */
export const LEATHER = { top: '#6a2416', bot: '#3a120a', ring: '#2a0c06', gilt: '#c9a24e' };
export const SATCHEL = { top: '#8a5430', mid: '#6a3a1e', bot: '#4e2810', stitch: 'rgba(240,210,150,0.55)', edge: '#2a1406' };
export const GLASS = { top: 'rgba(30,16,8,0.72)', bot: 'rgba(20,10,5,0.82)', line: 'rgba(201,162,78,0.7)' };
/** Leather tabs and buttons (.t1 .chat .tabs span, .on). */
export const TAB = { top: '#5a2a16', bot: '#3a180c', text: '#e9cf8a', onTop: '#8a3c1c', onBot: '#5a2410', onText: '#fff1c0' };
/** The rings round every vellum panel: inset 1 px #6b4a1a, 3 px #e9c873, 4 px #6b4a1a, then a warm inner shade. */
export const RING = { dark: '#6b4a1a', gilt: '#e9c873', glow: 'rgba(110,70,20,0.42)', shadow: 'rgba(0,0,0,0.55)' };

/** Ink on vellum (.pf .name, .sub, .q .qt and its illuminated first letter, .q .qh). */
export const INK = {
  text: '#2a1a0e', name: '#3a1608', sub: '#6a4a26', rubric: '#5a0f0a', label: '#8a6a20', initial: '#1f3d8a',
  initialShade: '#e9c873', rule: 'rgba(107,74,26,0.4)', faint: '#7a5a36',
};
/** Light text on leather and glass (.chat body text, tabs, .zone). */
export const LIGHT = { text: '#efe6d2', gilt: '#f6dc8a', zone: '#f8e6b0', sub: '#e9dcbc' };

/** Item rarity: the game's RARITY_COLOR (gamedata.js) on dark wells, and the prototype's ink versions on vellum
 *  (.tip-t1 .epic #7a1fc0, .rare #8a6200; the rest darkened the same way so each still reads as its colour). */
export const RARITY = { junk: '#8e8997', common: '#e8e8e8', magic: '#6f8cff', uncommon: '#6f8cff', rare: '#ffd34d', epic: '#a335ee', legendary: '#ff8a2a', set: '#3cdc6a' };
export const RARITY_INK = { junk: '#6e6878', common: '#2a1a0e', magic: '#2440b8', uncommon: '#2440b8', rare: '#8a6200', epic: '#7a1fc0', legendary: '#a84800', set: '#1a7a3a' };

/** The bitmap fonts' named colours (core/font.js NAMED_COLORS) as ink on vellum. Anything not named here is darkened
 *  by `inkFor` when it is too pale to read on a page. Rarity names map through RARITY_INK. */
export const ON_VELLUM = {
  white: INK.text, text: INK.text, cream: INK.text, damage: INK.text, gray: INK.sub, grey: INK.sub, dim: INK.faint,
  dark: INK.sub, gold: '#7a5200', crit: '#7a5200', yellow: '#7a5a00', orange: '#9a4a10', red: '#9a1a10', pink: '#9a3a5a',
  green: '#2d6a1d', hp: '#1d6a1d', heal: '#1d6a1d', teal: '#0d5a5a', cyan: '#0d5a5a', blue: '#1f3d8a', mp: '#1f3d8a',
  violet: '#5a2a90', purple: '#5a2a90', brown: '#6a4020', fury: '#9a4a10', ink: INK.text, black: INK.text,
  ...RARITY_INK,
};

const hexRgb = (h) => { const s = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)); };
/** Relative brightness 0..1 of a #rrggbb colour (null for anything else). */
export function lum(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const [r, g, b] = hexRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
/** The colour to draw text named or given as `c` (resolved to hex by `resolve`) on a vellum page. */
export function inkFor(c, resolve) {
  if (c && ON_VELLUM[c]) return ON_VELLUM[c];
  const hex = resolve ? resolve(c) : c;
  for (const [k, v] of Object.entries(RARITY)) if (v.toLowerCase() === String(hex).toLowerCase()) return RARITY_INK[k];
  const L = lum(hex);
  if (L == null || L < 0.5) return hex;
  // a pale colour: keep its hue, take it down to ink weight
  const [r, g, b] = hexRgb(hex), k = 0.42 / L;
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0')).join('')}`;
}
