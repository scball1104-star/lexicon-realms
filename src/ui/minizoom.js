// Minimap zoom (BACKLOG row 230, a player's note relayed 2026-12-23: "allow zoom in/out of minimap"). Pure: no canvas and
// no storage, so Node tests check it (qa/tests/minizoom.test.mjs).
//
//   ZOOM_STEPS             the five stops, as a factor of today's minimap scale (1 = 3 HUD px a tile, the default)
//   cleanZoom(v)           options.miniZoom made safe: a stop (the nearest one), 1 for anything unreadable or missing
//   stepZoom(v, n)         the stop n steps in (+) or out (-), kept inside the stops
//   zoomPpt(ppt, z)        px a tile at zoom z: unchanged at 1, else whole px (the map pass bakes on whole device px)
//   chunkTiles(z, base)    tiles a side of one minimap vellum chunk at zoom z: about the same device px as today's at
//                          every stop, so the 9-chunk cache holds what is on screen plus its ring at any zoom
//   viewOrigin(...)        where the view starts in the zone's map px: the player centred, clamped to the zone (today's)
//   createZoomWheel()      the mouse wheel over the minimap: one stop a notch; a trackpad's small steps add up to one
//   pixelZoomBoxes(L, s)   the + and - targets of the pixel HUD (Lantern and Classic), in the plain layout's HUD px
//   tomeZoomBoxes(d, ...)  the same on the Grand tome's round map, in its design px
//   zoomRects(L)           the targets as they land on the screen (HUD px), after the player moved or resized the map
//
// The targets sit INSIDE the minimap's own box, stacked at its left edge, so they move and scale with it (hudmove) and
// never meet the map buttons, the tracker or anything placed just outside the map. On a phone each is at least the HUD's
// minimum (44 css px: L.minHit on the pixel HUD, 44 design px on the tome); a map the player shrank below the size that
// holds two of them gets the largest pair that still fits inside it.
// Stored on the device as options.miniZoom (src/ui/save.js DEFAULT_OPTIONS), never in the hero save.

export const ZOOM_STEPS = Object.freeze([0.5, 0.75, 1, 1.5, 2]);
export const ZOOM_DEFAULT = 1;

/** options.miniZoom made safe: the nearest stop, or 1 (today's scale) when missing or unreadable. */
export function cleanZoom(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return ZOOM_DEFAULT;
  let best = ZOOM_DEFAULT, err = Infinity;
  for (const s of ZOOM_STEPS) { const e = Math.abs(Math.log(v / s)); if (e < err - 1e-9) { err = e; best = s; } }
  return best;
}
/** The stop n steps in (n > 0) or out (n < 0) from v, kept inside the stops. */
export function stepZoom(v, n) {
  const i = ZOOM_STEPS.indexOf(cleanZoom(v)), k = Math.round(n) || 0;
  return ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, i + k))];
}
/** Can v still go n steps that way? (the + or - target is dimmed when not) */
export const canStep = (v, n) => stepZoom(v, n) !== cleanZoom(v);
/** "1.5x" for the targets' tooltips. */
export const zoomWord = (v) => `${cleanZoom(v)}x`;

/** px a tile at zoom z: exactly ppt at 1 (today, untouched), else rounded to whole px, at least 1. */
export function zoomPpt(ppt, z) { return z === 1 ? ppt : Math.max(1, Math.round(ppt * z)); }
/** Tiles a side of one minimap chunk at zoom z (base: today's 32). */
export function chunkTiles(z, base = 32) { return z === 1 ? base : Math.max(8, Math.round(base / z)); }

/** The view's corner in the zone's map px (ppt px a tile): the player (px, py in sub-units, 16 a tile) centred, kept on
 *  the zone; an axis the zone does not fill starts at 0 (today's minimap). */
export function viewOrigin(px, py, zoneW, zoneH, ppt, w, h) {
  const mw = zoneW * ppt, mh = zoneH * ppt;
  return {
    sx: Math.max(0, Math.min(mw - w, Math.round((px / 16) * ppt - w / 2))),
    sy: Math.max(0, Math.min(mh - h, Math.round((py / 16) * ppt - h / 2))),
  };
}

/** The wheel over the minimap: returns +1 (in), -1 (out) or 0 for a wheel event at time t (seconds). */
export function createZoomWheel() {
  let sum = 0, at = -9;
  return (ev, t) => {
    const d = (ev.deltaY || 0) * (ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 300 : 1) * (ev.ctrlKey ? 4 : 1);
    if (t - at > 0.4 || d * sum < 0) sum = 0;
    at = t; sum += d;
    if (Math.abs(sum) < 60) return 0;
    const n = sum < 0 ? 1 : -1;
    sum = 0;
    return n;
  };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Two targets stacked at the left of `piece` (the box they may use), centred on the map's middle row and kept inside the
 * piece. hit: the target's side in the piece's own units; it shrinks only when the piece cannot hold two. cx: the
 * targets' centre x (null: flush with the piece's left edge). vis: the drawn glyph's side, centred in its target and kept
 * on the map (`map`). Returns { plus, minus, plusVis, minusVis } in the piece's own units.
 */
function stack(piece, map, hit, { gap = 1, cx = null, vis = 0 } = {}) {
  const h = Math.min(hit, (piece.h - gap) / 2), w = Math.min(hit, piece.w);
  const total = 2 * h + gap;
  const y0 = clamp(map.y + map.h / 2 - total / 2, piece.y, piece.y + piece.h - total);
  const x = clamp(cx == null ? piece.x : cx - w / 2, piece.x, piece.x + piece.w - w);
  const plus = { x, y: y0, w, h }, minus = { x, y: y0 + h + gap, w, h };
  const glyph = (r) => {
    const v = Math.min(vis, r.w, r.h);
    return { x: clamp(r.x + (r.w - v) / 2, map.x + 1, map.x + map.w - 1 - v), y: clamp(r.y + (r.h - v) / 2, map.y + 1, map.y + map.h - 1 - v), w: v, h: v };
  };
  return { plus, minus, plusVis: glyph(plus), minusVis: glyph(minus) };
}

/**
 * The pixel HUD's targets (Lantern and Classic), in the plain layout's HUD px; s: the minimap piece's scale (hudmove),
 * so a phone's targets keep L.minHit on the screen when the player shrinks the map. A phone may use the zone label's
 * strip over the map too (the map is 44 HUD px tall there); a PC keeps to the map's own frame.
 */
export function pixelZoomBoxes(L, s = 1) {
  const mm = L.minimap, map = { x: mm.x + 3, y: mm.y + 3, w: mm.w - 6, h: mm.h - 6 };
  const top = L.touch && L.zoneLabel ? Math.min(mm.y, L.zoneLabel.y) : mm.y;
  const piece = { x: mm.x, y: top, w: mm.w, h: mm.y + mm.h - top };
  const hit = (L.touch ? Math.max(L.minHit || 24, 24) : 12) / Math.min(1, s || 1);
  return stack(piece, map, hit, { gap: 1, vis: L.touch ? 11 : 9 });
}

/**
 * The Grand tome's targets on its round map, in design px (d: tomeLayout's design boxes): two gilt studs on the map's left
 * edge, the rim around them. A phone's are 44 design px (= 44 css px) and may reach the ribbon hanging under the map.
 */
export function tomeZoomBoxes(d, phone, s = 1) {
  const M = d.mm, map = { x: M.cx - M.r, y: M.cy - M.r, w: 2 * M.r, h: 2 * M.r };
  const bottom = phone && d.ribbon ? Math.max(M.y + M.h, d.ribbon.y + d.ribbon.h) : M.y + M.h;
  const piece = { x: M.x, y: M.y, w: M.w, h: bottom - M.y };
  const hit = (phone ? 44 : 28) / Math.min(1, s || 1);
  return stack(piece, map, hit, { gap: 2, cx: M.cx - M.r * 0.8, vis: phone ? 22 : 24 });
}

const xf = (X, r) => (X ? { x: r.x * X.s + X.dx, y: r.y * X.s + X.dy, w: r.w * X.s, h: r.h * X.s } : r);
/** The targets where they land on the screen (HUD px) for a layout from layout.js or tome/layout.js, after hud_move.js
 *  applyHud (L.xf.minimap) when the player moved or resized the map. { plus, minus }. */
export function zoomRects(L) {
  const X = (L.xf && L.xf.minimap) || null, s = X ? X.s : 1;
  if (L.tome) {
    const k = L.tome.k, b = tomeZoomBoxes(L.tome.d, L.tome.phone, s);
    const R = (r) => xf(X, { x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k });
    return { plus: R(b.plus), minus: R(b.minus) };
  }
  const b = pixelZoomBoxes(L.base || L, s);
  return { plus: xf(X, b.plus), minus: xf(X, b.minus) };
}

/** The hit region of one target (ui.js regions): `which` 'in' or 'out', rect in the drawing code's units, z the zoom now.
 *  miniZoom (+1 / -1) lets ui.js send the wheel over a target to the map as well. */
export function zoomRegion(which, rect, z, act, touch = false) {
  const n = which === 'in' ? 1 : -1, can = canStep(z, n);
  return {
    rect, kind: 'button', label: `minizoom:${which}`, miniZoom: n,
    on: () => { if (can && act && act.setOption) act.setOption('miniZoom', stepZoom(z, n)); },
    tip: { title: n > 0 ? 'Zoom in' : 'Zoom out', sub: `Minimap ${zoomWord(z)}${can ? '' : n > 0 ? ' (closest)' : ' (widest)'}`,
      ...(touch ? {} : { body: 'The mouse wheel over the minimap zooms too.' }) },
  };
}
