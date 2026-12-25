// Floating combat numbers in the 3D renderer, coloured by school (foedebuffs lane, 2026-12-18). A player asked for
// damage over time to read by colour: fire red, poison green, crits yellow. The 2D renderer's numbers live in
// src/render/ (frozen) and keep their look; this is the same feel pass (sizes, slots, the wait for a bolt, the rise and
// fade all come from src/render's pure helpers) with one change: the colour.
//
//   numberColor(n, { own, onMe }) -> a variant name of the tinted number font (pure, node tested)
//   placeUnder(rect, placed, top)  -> [slot, x, y]: a free spot, folded under the ceiling (pure, node tested)
//   NUM_TINT                         school -> tint of the white number row
//   createNumbers3d({ numFont, hold, phone, ceil })
//     .feed(events, now)  .setPlayer(id)  .update(now, anchorOf)  .draw(g, toHud, now)
//
// The tinted font: the white row of font_num.png copied once per tint and multiplied by it (the 1 px ink outline stays
// ink), appended under the sheet as new variant rows. Built once, on the first draw; nothing is allocated per number.
import { planEvent, floaterMotion } from '../render/fxplan.js';
import { numberScale, overlaps, SLOTS, slotOffset, releaseHeld } from '../render/feel_numbers.js';
import { BitmapFont } from '../core/font.js';

// Tints over the white row's light-to-grey gradient. Picked to read over the 3D grass, dirt and stone with the outline.
// Heals keep their own green row ('+' numbers on friends); nature is a sharper yellow-green so poison never reads as a heal.
export const NUM_TINT = {
  fire: '#ff6a3c',     // red-orange
  nature: '#a8f03a',   // poison: acid green
  shadow: '#c08cff',   // purple
  light: '#fff4c4',    // gold-white
  ink: '#58c8ff',      // cyan
  frost: '#d8f2ff',    // pale ice
  crit: '#ffe43a',     // every crit (any school): yellow, and bigger as before
};
const ROW_H = 13;      // font_num.json: variant rows 13 px apart, the white row at 0

/** The font variant a number draws in. own: you dealt it; onMe: it hit you. Words (MISS, GUARD) keep their art. */
export function numberColor(n, { own = false, onMe = false } = {}) {
  const st = n.style;
  if (st === 'word') return null;
  if (st === 'heal' || st === 'healcrit') return 'heal';
  if (st === 'crit') return 'crit_y';
  if (onMe || st === 'taken') return 'red';            // a hit on you stays red, whatever its school
  if (n.school && NUM_TINT[n.school]) return n.school;  // also damage over time (the tick's own school)
  return own ? 'white' : 'gray';                        // physical: as before
}

/** Where slot i puts a number whose spot as drawn is r: it stops at the ceiling (top) as before, and a line-up slot that
 *  would cross it goes a line down instead. */
export function slotAt(i, r, top) {
  const [ox, oy] = slotOffset(i, r.w, r.h), base = Math.max(r.y, top);
  return [r.x + ox, base + oy < top ? base - oy : base + oy];
}
/** pickSlot (feel_numbers.js) through slotAt, so numbers on a foe near the top of the screen spread out instead of all
 *  pressing onto the ceiling line in one spot. Returns [slot, x, y]. */
export function placeUnder(r, placed, top, width = 0) {
  let first = null;
  for (let i = 0; i < SLOTS.length; i++) {
    const [x0, y] = slotAt(i, r, top), x = Math.round(keepIn(x0, r.w, width));
    const q = { x, y, w: r.w, h: r.h };
    if (!first) first = [i, q.x, q.y];
    if (!placed.some((p) => overlaps(p, q))) return [i, q.x, q.y];
  }
  return first;
}

/** A number drawn from x, W wide, kept inside a screen `width` wide with `pad` to spare (a foe at a phone's edge cut its
 *  numbers in half, verify_foedebuffs.md). No width known, or a number wider than the screen: x as it was. */
export function keepIn(x, W, width, pad = 4) {
  if (!(width > 0) || W + pad * 2 > width) return x;
  return Math.min(Math.max(x, pad), width - pad - W);
}

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** The number font with one tinted row per NUM_TINT entry (variant names: the school, and 'crit_y'). Browser only. */
export function tintedNumFont(nf) {
  const img = nf && nf.source;
  if (!img || !(img.width > 0) || typeof document === 'undefined') return null;
  const names = Object.keys(NUM_TINT), W = img.width, H0 = img.height;
  const c = document.createElement('canvas');
  c.width = W; c.height = H0 + names.length * ROW_H;
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) return null;
  x.drawImage(img, 0, 0);
  const base = x.getImageData(0, 0, W, ROW_H);
  const variants = { ...(nf.variants || {}) };
  names.forEach((name, i) => {
    const [r, g, b] = hexRgb(NUM_TINT[name]), d = new ImageData(new Uint8ClampedArray(base.data), W, ROW_H), p = d.data;
    for (let k = 0; k < p.length; k += 4) { p[k] = (p[k] * r) / 255; p[k + 1] = (p[k + 1] * g) / 255; p[k + 2] = (p[k + 2] * b) / 255; }
    x.putImageData(d, 0, H0 + i * ROW_H);
    variants[name === 'crit' ? 'crit_y' : name] = H0 + i * ROW_H;
  });
  return new BitmapFont({ ...nf.def, variants }, c, { id: 'num3d' });
}

// mistcue (2026-12-24): MIST, the word over a boss in the mist for its packs (src/sim/dungeons.js waits) when a blow is
// turned away. The number sheet has no MIST art, so it is drawn here once, pixel by pixel, in the sheet's style: 2 px
// strokes, a 1 px ink outline, 11 px high like MISS and IMMUNE. A pale mist-blue, so it never reads as a miss.
const MIST_GLYPHS = [
  ['11...11', '111.111', '1111111', '11.1.11', '11...11', '11...11', '11...11', '11...11', '11...11'],
  ['1111', '.11.', '.11.', '.11.', '.11.', '.11.', '.11.', '.11.', '1111'],
  ['.11111', '11....', '11....', '11....', '.1111.', '....11', '....11', '....11', '11111.'],
  ['111111', '..11..', '..11..', '..11..', '..11..', '..11..', '..11..', '..11..', '..11..'],
];
/** The MIST word's pixels: { w, h, px: [[x, y], ...] } (pure, node tested). */
export function mistWordPixels() {
  const px = [];
  let x0 = 1;
  for (const gl of MIST_GLYPHS) {
    gl.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === '1') px.push([x0 + x, 1 + y]); });
    x0 += gl[0].length + 1;
  }
  return { w: x0, h: 11, px };
}
let mistArt = null;
/** MIST as a canvas (browser only): the outline first, then the fill, top light to bottom mist-blue. */
function mistWordArt() {
  if (mistArt || typeof document === 'undefined') return mistArt;
  const { w, h, px } = mistWordPixels(), c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  if (!x) return null;
  x.fillStyle = '#14101e';
  for (const [a, b] of px) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) x.fillRect(a + dx, b + dy, 1, 1);
  const fill = ['#ffffff', '#f2f8ff', '#e4f0ff', '#d6e8ff', '#c8e0fc', '#bad6f6', '#acccf0', '#a0c2ea', '#94b8e4'];
  for (const [a, b] of px) { x.fillStyle = fill[b - 1] || fill[fill.length - 1]; x.fillRect(a, b, 1, 1); }
  mistArt = { canvas: c, w, h };
  return mistArt;
}

export function createNumbers3d({ numFont, hold = null, phone = () => false, ceil = () => 0, width = () => 0, wordFor = null }) {
  const floats = [], lastPos = new Map(), placed = [];
  let playerId = null, seq = 0, tinted = null, tintTried = false, scratch = null;

  function feed(events, now) {
    for (const ev of events || []) {
      if (ev.type !== 'damage' && ev.type !== 'heal') continue;
      for (const s of planEvent(ev, { playerId })) {
        if (s.kind !== 'number') continue;
        s.src = ev.src; s.school = ev.type === 'heal' ? 'heal' : ev.school || 'physical'; s.periodic = !!ev.periodic;
        if (s.style === 'word' && wordFor) { const w = wordFor(s, ev); if (w) s.word = w; }   // mistcue: MIST in place of IMMUNE
        s.t0 = now; s.seed = seq++; s.born = now; s.held = !!(hold && hold(s));
        floats.push(s);
        if (floats.length > 40) floats.shift();
      }
    }
  }

  /** anchorOf(id) -> { x, y, h } or null; the last place of each id is kept (a number on a foe that just died). */
  function update(now, anchorOf) {
    for (const f of floats) {
      const a = anchorOf(f.dst);
      if (!a) continue;
      const p = lastPos.get(f.dst);
      if (p) { p.x = a.x; p.y = a.y; p.h = a.h; } else lastPos.set(f.dst, { x: a.x, y: a.y, h: a.h });
    }
    releaseHeld(floats, now, hold);
    for (let i = floats.length - 1; i >= 0; i--) if (!floats[i].held && !floaterMotion(floats[i].style, now - floats[i].t0, floats[i].seed)) floats.splice(i, 1);
    if (lastPos.size > 64) for (const id of lastPos.keys()) if (!floats.some((f) => f.dst === id)) lastPos.delete(id);
  }

  function scratchCtx(w, h) {
    if (!scratch) scratch = document.createElement('canvas');
    if (scratch.width < w || scratch.height < h) { scratch.width = Math.max(scratch.width, w); scratch.height = Math.max(scratch.height, h); }
    const c = scratch.getContext('2d');
    c.clearRect(0, 0, w, h);
    c.imageSmoothingEnabled = false;
    return c;
  }

  // drawFeelNumbers (src/render/feel_numbers.js) with the colour by school
  function draw(g, toHud, now) {
    const nf0 = numFont();
    if (!nf0) return;
    if (!tintTried) { tintTried = true; tinted = tintedNumFont(nf0); }
    const nf = tinted || nf0, ph = !!phone(), top = ceil() || 0, wide = width() || 0;
    placed.length = 0;
    for (const n of floats) {
      if (n.held) continue;
      const t = now - n.t0, m = floaterMotion(n.style, t, n.seed);
      if (!m) continue;
      const a = lastPos.get(n.dst);
      if (!a) continue;
      const own = n.src != null && n.src === playerId, onMe = n.dst === playerId;
      const k = numberScale(n.style, t, { own, onMe, phone: ph });
      const crit = n.style === 'crit' || n.style === 'healcrit';
      const text = n.style === 'word' ? '' : crit ? `${n.text}!` : n.text;
      const art = n.style === 'word' && n.word === 'MIST' ? mistWordArt() : null;   // mistcue
      const wr = n.style === 'word' ? (art ? [0, 0, art.w, art.h] : nf.words[n.word]) : null;
      if (n.style === 'word' && !wr) continue;
      const w0 = (wr ? wr[2] : nf.measure(text)) + 2, h0 = (wr ? wr[3] : nf.lineHeight) + 2;
      const W = w0 * k, H = h0 * k;
      const [hx, hy] = toHud(a.x, a.y - (a.h || 24) - 2);
      let x = Math.round(hx + m.dx - W / 2), y = Math.round(hy + Math.round(m.dy * 1.3) - H);
      const r = { x: Math.round(keepIn(x, W, wide)), y, w: W, h: H };   // pulled in from the edge first, so the free slot is picked where it will be drawn
      if (n.slot == null) n.slot = placeUnder(r, placed, top, wide)[0];
      [x, y] = slotAt(n.slot, r, top);    // stops at the toast line; a line-up slot there goes a line down
      x = Math.round(keepIn(x, W, wide));  // and stays on the screen left and right
      placed.push({ x, y, w: W, h: H });
      const alpha = m.alpha * (own || onMe || crit ? 1 : 0.85);
      const c = scratchCtx(w0 + 2, h0 + 2);
      if (art) c.drawImage(art.canvas, 1, 1);
      else if (wr) nf.drawWord(c, n.word, 1, 1);
      else nf.draw(c, text, 1, 1, { color: (tinted ? numberColor(n, { own, onMe }) : null) || ({ dmg: own ? 'white' : 'gray', crit: 'crit', heal: 'heal', healcrit: 'heal', taken: 'red' }[n.style] || 'white') });
      const a0 = g.globalAlpha, s0 = g.imageSmoothingEnabled;
      g.imageSmoothingEnabled = false; g.globalAlpha = a0 * alpha;
      g.drawImage(scratch, 0, 0, w0, h0, x, y, W, H);
      g.globalAlpha = a0; g.imageSmoothingEnabled = s0;
    }
  }

  return { feed, update, draw, setPlayer(id) { playerId = id; }, get count() { return floats.length; },
    /** drivers: what is on screen now ({ text, school, colour, held, slot }) */
    get list() { return floats.map((f) => ({ text: f.text, style: f.style, word: f.word || null, school: f.school, color: numberColor(f, { own: f.src === playerId, onMe: f.dst === playerId }), held: f.held, slot: f.slot, t0: f.t0 })); } };
}
