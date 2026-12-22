// Drawing a moved HUD piece on the pixel layer (hudmove, 2026-12-21; the places come from src/ui/hud_move.js).
//
//   layer.piece(id, ctx, regions, fn)   runs fn(c, L0) where L0 is the plain layout: the piece's own code draws at its
//                                       usual spot and c carries it to where the player put it; the regions it pushes
//                                       follow. A piece that was not changed draws straight onto ctx, as before.
//
// A piece that was only moved stays on the HUD layer (whole pixels). A resized one would lose its letters there (the layer
// is 640x360), so it draws onto a canvas the size of the screen, laid under the HUD layer (compose, from ui.drawTomeUnder).
import { xfRect } from './hud_move.js';

export function createPieceLayer(makeCanvas = null) {
  const make = makeCanvas || ((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
  let L = null, lay = null, W = 0, H = 0, canvas = null, cx = null, used = false, dirty = false;
  function hiRes() {
    if (!canvas) { canvas = make(W, H); cx = canvas.getContext('2d'); }
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; dirty = false; }
    if (!used && dirty) { cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, W, H); }
    used = dirty = true;
    return cx;
  }
  return {
    begin(layout, screen, w, h) { L = layout; lay = screen; W = w; H = h; used = false; },
    piece(id, ctx, regions, fn) {
      const X = L && L.xf && L.xf[id];
      if (!X) return fn(ctx, (L && L.base) || L);
      const n0 = regions ? regions.length : 0;
      let c = ctx;
      if (X.s !== 1 && lay && W > 1) {
        c = hiRes();
        c.save(); c.setTransform(lay.base * X.s, 0, 0, lay.base * X.s, lay.ox + X.dx * lay.base, lay.oy + X.dy * lay.base);
        c.imageSmoothingEnabled = false; c.globalAlpha = 1;
      } else { c.save(); c.translate(Math.round(X.dx), Math.round(X.dy)); if (X.s !== 1) c.scale(X.s, X.s); }
      try { return fn(c, L.base); } finally {
        c.restore();
        if (regions) for (let i = n0; i < regions.length; i++) regions[i] = { ...regions[i], rect: xfRect(X, regions[i].rect) };
      }
    },
    /** What the piece's own code should see as the units on screen (to fade over a fight): the rects in its own space. */
    local(id, rects) {
      const X = L && L.xf && L.xf[id];
      return !X || !rects ? rects : rects.map((r) => (r ? { x: (r.x - X.dx) / X.s, y: (r.y - X.dy) / X.s, w: r.w / X.s, h: r.h / X.s } : r));
    },
    get used() { return used; },
    /** Lay the resized pieces on the game canvas; `under`: windows (HUD px) that must stay clear of them. */
    compose(dev, under = []) {
      if (!used || !dev || !lay) return;
      dev.save(); dev.setTransform(1, 0, 0, 1, 0, 0);
      if (under.length) {
        // one clip each: windows may overlap, and an even-odd clip of two overlapping ones would open again
        for (const r of under) { dev.beginPath(); dev.rect(0, 0, W, H); dev.rect(lay.ox + r.x * lay.base, lay.oy + r.y * lay.base, r.w * lay.base, r.h * lay.base); dev.clip('evenodd'); }
      }
      dev.globalAlpha = 1; dev.drawImage(canvas, 0, 0); dev.restore();
    },
  };
}
