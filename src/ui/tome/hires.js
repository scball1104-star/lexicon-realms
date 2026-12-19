// The hi-res window layer (wintome, 2026-12-18). The HUD and every window used to draw on the HUD layer: 640x360 (or the
// whole window at the same scale), blown up by whole pixels onto the screen. Smooth frames and fonts cannot live there.
//
// The choice: the windows keep drawing with the same code, in the same HUD px, but onto a second canvas the size of the
// screen whose transform is the HUD layer's own scale and origin (layout.base, ox, oy). Rects, gradients, curves and
// canvas text then land on device pixels; pixel icons are scaled by whole pixels with smoothing off, as before. Layout,
// regions, hit tests and drags are untouched because nothing about HUD px changes.
//
// It reaches the screen the way the map art already does (minimap.js "map pass"): ui.drawMapPass, which main.js runs
// inside renderer.drawHud just before the HUD layer is laid over the game canvas, draws this canvas onto the game
// canvas; ui.js clears each drawn window's rect out of the HUD layer so the window shows through it, and whatever the
// HUD layer draws after the windows (toasts, the menu bar, cards) stays on top exactly as before. No change to
// src/render/, src/render3d/ or main.js was needed.
//
// The context carries three marks the drawing code can read:
//   ctx.__tome = true                the hi-res window layer (tome.js swaps frames, text and slots for it)
//   ctx.__realTf()                   the real device transform
//   ctx.getTransform()               answers in HUD px (the HUD layer's own transform), so code that reads its
//                                    translation (menus.js drawMap, the Character doll) works unchanged
export function createHiRes(makeCanvas = null) {
  const make = makeCanvas || ((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
  let canvas = null, ctx = null, used = false, lay = null, onHole = null, holes = [];
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;   // this frame's drawn box, device px
  const proto = typeof CanvasRenderingContext2D !== 'undefined' ? CanvasRenderingContext2D.prototype : null;

  function ensure(w, h) {
    if (!canvas) {
      canvas = make(w, h);
      ctx = canvas.getContext('2d');
      const real = proto && proto.getTransform ? () => proto.getTransform.call(ctx) : () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      ctx.__tome = true;
      ctx.__realTf = real;
      // a hole cut in a window (the world map's art, the Character doll) is a dark surface: text over it keeps its colour
      const clear0 = ctx.clearRect.bind(ctx);
      ctx.clearRect = (x, y, w, h) => {
        clear0(x, y, w, h); if (onHole) onHole(x, y, w, h);
        // the hole in device px: the HUD frames painted under this layer must skip it (ui.drawTomeUnder clips them)
        const m = real(); if (m.a > 0 && m.d > 0 && w > 0 && h > 0 && !(x === 0 && y === 0 && w === canvas.width && h === canvas.height)) holes.push({ x: m.a * x + m.e, y: m.d * y + m.f, w: m.a * w, h: m.d * h });
      };
      ctx.getTransform = () => {
        const m = real(), b = (lay && lay.base) || 1, ox = (lay && lay.ox) || 0, oy = (lay && lay.oy) || 0;
        const v = [m.a / b, m.b / b, m.c / b, m.d / b, (m.e - ox) / b, (m.f - oy) / b];
        return typeof DOMMatrix !== 'undefined' ? new DOMMatrix(v) : { a: v[0], b: v[1], c: v[2], d: v[3], e: v[4], f: v[5] };
      };
    }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  return {
    get ctx() { return ctx; },
    get canvas() { return canvas; },
    get layout() { return lay; },
    /** Start a frame: size the canvas to the game canvas, clear it, put on the HUD layer's scale. */
    begin(layout, devW, devH) {
      lay = layout;
      ensure(Math.max(1, devW | 0), Math.max(1, devH | 0));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(layout.base, 0, 0, layout.base, layout.ox, layout.oy);
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 1;
      used = false; holes = []; bx0 = by0 = Infinity; bx1 = by1 = -Infinity;
      return ctx;
    },
    /** fn(x, y, w, h) on every clearRect the windows make (HUD px, under the current transform). */
    set onHole(fn) { onHole = fn; },
    /** Something was drawn this frame (composite() skips an empty layer); with a box (device px), only that much is laid down. */
    mark(x0, y0, x1, y1) { used = true; if (x0 != null) { bx0 = Math.min(bx0, x0); by0 = Math.min(by0, y0); bx1 = Math.max(bx1, x1); by1 = Math.max(by1, y1); } },
    get used() { return used; },
    /** This frame's holes (the world map's art, the Character doll), device px: the map art or 3D shows there. */
    get holes() { return used ? holes : []; },
    /** Lay this frame's windows on the game canvas (before the HUD layer goes over it). */
    composite(dev) {
      if (!used || !canvas || !dev) return;
      dev.save();
      dev.setTransform(1, 0, 0, 1, 0, 0);
      dev.globalAlpha = 1;
      dev.globalCompositeOperation = 'source-over';
      // only the drawn box (padded for shadows, corners and seals that reach past a frame): the rest is empty
      const pad = 48, x0 = Math.max(0, Math.floor(bx0 - pad)), y0 = Math.max(0, Math.floor(by0 - pad));
      const x1 = Math.min(canvas.width, Math.ceil(bx1 + pad)), y1 = Math.min(canvas.height, Math.ceil(by1 + pad));
      if (x1 > x0 && y1 > y0) dev.drawImage(canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
      else dev.drawImage(canvas, 0, 0);
      dev.restore();
    },
  };
}
