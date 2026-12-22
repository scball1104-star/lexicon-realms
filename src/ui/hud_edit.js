// Edit HUD (hudmove, 2026-12-21): Settings, HUD layout. Every HUD piece shows an outline and its name; drag it to move it,
// drag its gold corner (or press - and +) to resize it; Whole HUD sizes everything at once. Done keeps the changes on this
// device (options.hudLayout), Cancel puts them back. Esc is Done. The world does not stop, so it closes by itself, keeping
// the changes, when a fight starts, the hero falls or a window opens.
//
//   const e = createHudEdit({ g, toast, opts, key, saved, save })
//     opts() -> hudPieces options; key() -> which stored layout is in use; saved() -> all four; save(all)
//   e.open(); e.close(keep)      e.on, e.draft (the layout ui.js applies while editing)
//   e.frame({ L, busy })         once a frame, before drawing; busy: why it must close, or null
//   e.drawPieces(ctx); e.drawPanel(ctx, regions)
//   e.down(p); e.move(p); e.up() the mouse or one finger, HUD px
// The geometry is hud_move.js.
import { hudPieces, placePiece, entryAt, sizeStep, groupScale, pieceScale, cleanProfile, cleanLayouts, emptyProfile, isEmptyProfile, PROFILES, SIZE_MIN, SIZE_MAX, SIZE_STEP, ALL_MIN, ALL_MAX } from './hud_move.js';
import { inRect } from './layout.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const GOLD = '#ffd34d', PALE = '#e8e0cc', INK = '#14101e';

export function createHudEdit({ g, toast, opts, key, saved, save }) {
  const E = { on: false, key: null, draft: null, sel: null, drag: null, guide: [], panel: null, box: null, btns: [], L: null, pieces: [], boxes: {} };

  function measure() {
    // a phone's Whole HUD lays the tome out again, so the pieces are measured on the layout in use
    const L = E.L && (E.L.base || E.L);
    if (!L) return;
    E.pieces = hudPieces(L, opts());
    E.boxes = Object.fromEntries(E.pieces.map((p) => [p.id, placePiece(p, E.draft.p[p.id], E.draft.all, L)]));
  }
  const base = () => E.L.base || E.L;
  const find = (id) => E.pieces.find((p) => p.id === id) || null;
  const own = (id) => (E.draft.p[id] && E.draft.p[id].s) || 1;
  /** The share of the design a piece is really drawn at (its own size, held up by the smallest a finger can press). */
  const shown = (p) => pieceScale(p, E.draft.p[p.id], E.draft.all, base()) / groupScale(p, E.draft.all, base());
  function put(id, e) {
    if (e && (e.h || (e.s && e.s !== 1))) E.draft.p[id] = e; else delete E.draft.p[id];
    measure();
  }
  function resize(id, s) {
    const e = { ...(E.draft.p[id] || {}) };
    if (s === 1) delete e.s; else e.s = s;
    put(id, e);
  }

  // ---- the handle: the corner away from the edge the piece hangs from, beside a small button rather than on it
  function corner(id) {
    const b = E.boxes[id], L = base();
    const left = b.x + b.w / 2 > L.W * 0.5, up = b.y + b.h / 2 > L.H * 0.5;   // toward the middle of the screen
    return { x: left ? b.x : b.x + b.w, y: up ? b.y : b.y + b.h, fx: left ? b.x + b.w : b.x, fy: up ? b.y + b.h : b.y, left, up };
  }
  function handle(id) {
    const c = corner(id), L = base(), b = E.boxes[id], n = L.touch ? Math.max(24, L.minHit || 0) : 9;
    const out = Math.min(b.w, b.h) < n * 1.6 ? n / 2 : 0;
    return { x: clamp(c.x - n / 2 + (c.left ? -out : out), 0, L.W - n), y: clamp(c.y - n / 2 + (c.up ? -out : out), 0, L.H - n), w: n, h: n };
  }
  /** Where the panel opens: near the middle, over as little of the HUD as it can. */
  function openSpot(w, h) {
    const L = base();
    let best = null;
    for (let y = 2; y <= L.H - h - 2; y += 8) for (let x = 2; x <= L.W - w - 2; x += 8) {
      let c = 12 * (Math.abs(x + w / 2 - L.W / 2) + Math.abs(y + h / 2 - L.H / 2));
      // (never under the phone's menu button: it is painted on top of everything)
      for (const [id, b] of Object.entries(E.boxes)) c += (L.touch && id === 'menu' ? 999 : 3) * Math.max(0, Math.min(x + w, b.x + b.w) - Math.max(x, b.x)) * Math.max(0, Math.min(y + h, b.y + b.h) - Math.max(y, b.y));
      if (!best || c < best.c) best = { x, y, c };
    }
    return best || { x: 0, y: 0 };
  }
  function snap(id, x, y) {
    const b = E.boxes[id], L = base(), near = 4;
    E.guide = [];
    const one = (v, len, screen, axis) => {
      for (const [at, line] of [[0, 0], [screen - len, screen - 1], [(screen - len) / 2, screen / 2]]) if (Math.abs(v - at) <= near) { E.guide.push({ axis, at: line }); return at; }
      return v;
    };
    return [one(x, b.w, L.W, 'x'), one(y, b.h, L.H, 'y')];
  }

  const api = {
    get on() { return E.on; },
    get draft() { return E.draft; },
    get selected() { return E.sel; },
    get boxes() { return E.boxes; },
    handleRect: () => (E.sel && E.boxes[E.sel] ? handle(E.sel) : null),
    open() {
      Object.assign(E, { on: true, key: key(), sel: null, drag: null, guide: [], panel: null, L: null, btns: [], box: null });
      E.draft = cleanProfile(saved()[E.key]);
    },
    close(keep) {
      if (!E.on) return;
      E.on = false; E.drag = null;
      if (keep) {
        const all = cleanLayouts(saved());
        all[E.key] = cleanProfile(E.draft);
        save(PROFILES.every((k) => isEmptyProfile(all[k])) ? null : all);
      }
    },
    frame({ L, busy }) {
      if (!E.on) return;
      if (busy || key() !== E.key) { api.close(true); if (busy === 'fight') toast('A fight! Your HUD changes are saved.', 3); return; }
      E.L = L; measure();
    },
    drawPieces(ctx) {
      const L = base();
      g.scrim(ctx, 0, 0, L.W, L.H, 70);
      for (const gd of E.guide) g.rect(ctx, gd.axis === 'x' ? Math.min(L.W - 1, Math.round(gd.at)) : 0, gd.axis === 'y' ? Math.min(L.H - 1, Math.round(gd.at)) : 0, gd.axis === 'x' ? 1 : L.W, gd.axis === 'x' ? L.H : 1, 'rgba(255,211,77,0.8)');
      const order = [...E.pieces].sort((a, b) => (a.id === E.sel) - (b.id === E.sel));
      const taken = [];
      const label = [];
      for (const p of order) {
        const b = E.boxes[p.id], sel = p.id === E.sel, x = Math.round(b.x), y = Math.round(b.y), x1 = Math.round(b.x + b.w) - 1, y1 = Math.round(b.y + b.h) - 1;
        if (y1 - y > 2) g.rect(ctx, x, y, x1 - x, y1 - y, sel ? 'rgba(255,211,77,0.16)' : 'rgba(104,145,217,0.16)');
        g.outline(ctx, x - 1, y - 1, x1 + 1, y1 + 1, INK);
        g.outline(ctx, x, y, x1, Math.max(y1, y + 1), sel ? GOLD : PALE);
        // the name: in the piece, stepped down past a name already there; over a thin piece
        const w = g.textW(p.name) + 6, thin = b.h < 13 || (L.touch && p.id === 'menu');   // the phone's menu button is painted over this layer
        const lx = clamp(Math.round(b.x + b.w / 2 - w / 2), 1, L.W - w - 1);
        let ly = clamp(Math.round(thin ? b.y - 13 : b.y + b.h / 2 - 6), 1, L.H - 13);
        for (let k = 0; k < 6 && taken.some((t) => lx < t.x + t.w && t.x < lx + w && ly < t.y + 12 && t.y < ly + 12); k++) ly = clamp(ly + (thin ? -12 : 12), 1, L.H - 13);
        taken.push({ x: lx, y: ly, w }); label.push([p.name, lx, ly, w, sel]);
      }
      for (const [name, lx, ly, w, sel] of label) { g.scrim(ctx, lx, ly, w, 12, 215); g.text(ctx, name, lx + 3, ly, sel ? 'gold' : 'cream'); }
      if (E.sel) {
        const h = handle(E.sel), c = corner(E.sel), n = L.touch ? 14 : h.w, x = Math.round(h.x + (h.w - n) / 2), y = Math.round(h.y + (h.h - n) / 2);
        g.rect(ctx, x - 1, y - 1, n + 2, n + 2, INK); g.rect(ctx, x, y, n, n, GOLD);
        const d = c.left === c.up ? 1 : -1;     // a slanted line the way it pulls
        for (let i = 2; i < n - 2; i++) g.rect(ctx, x + i, d > 0 ? y + i : y + n - 1 - i, 1, 2, INK);
      }
    },
    /** The panel: the chosen piece's size and reset, the whole HUD's, Cancel and Done. Drag it by its heading. */
    drawPanel(ctx, regions) {
      const L = base(), touch = !!L.touch, bh = touch ? Math.max(24, L.minHit || 0) : g.ls(15), lh = g.ls(12), gap = 3, pad = 7;
      const w = Math.min(L.W - 8, touch ? 262 : g.big ? 330 : 270), resetW = Math.max(g.textW('Reset piece'), g.textW('Reset all')) + 8;
      const lines = touch ? 1 : 2, h = 5 + lh * lines + 3 + 3 * (bh + gap) + 4;
      if (!E.panel) E.panel = openSpot(w, h);
      const x = E.panel.x = clamp(E.panel.x, 0, Math.max(0, L.W - w)), y = E.panel.y = clamp(E.panel.y, 0, Math.max(0, L.H - h));
      E.btns = []; E.box = { x, y, w, h };
      g.window(ctx, x, y, w, h, 'thin', 'slate', 0.97);
      regions.push({ rect: { x, y, w, h }, kind: 'window', id: 'hud_edit' });
      g.text(ctx, 'Edit HUD', x + pad, y + 4, 'gold');
      g.text(ctx, g.clip(touch ? (E.sel ? 'Pull the gold corner to resize.' : 'Drag a piece to move it.') : 'Drag a piece to move it. Esc: done', w - pad * 2 - g.textW('Edit HUD') - 10), x + w - pad, y + 4, 'gray', { align: 'right' });
      const sel = E.sel && find(E.sel);
      if (!touch) g.text(ctx, g.clip(sel ? 'Pull its gold corner to resize it.' : 'Pick a piece to resize it.', w - 2 * pad), x + pad, y + 4 + lh, 'gray');
      const button = (bx, by, bw, text, skin, id, on, live = true) => {
        g.window(ctx, bx, by, bw, bh, 'thin', live ? skin : 'slate', live ? 0.97 : 0.5);
        g.text(ctx, text, bx + Math.floor(bw / 2), by + Math.floor(bh / 2) - g.mid(6), live ? 'cream' : 'dim', { align: 'center' });
        const r = { rect: { x: bx, y: by, w: bw, h: bh }, kind: 'button', label: `hudedit:${id}` };
        regions.push(r); E.btns.push({ rect: r.rect, on: live ? on : () => {} });
      };
      const row = (by, name, v, lo, hi, id, set, stepTo, reset, resetText, live, canReset) => {
        const sq = touch ? bh : g.ls(16), rx = x + w - pad - resetW, sx1 = rx - gap - sq, labW = Math.floor(w * (touch ? 0.25 : 0.29)), sx0 = x + pad + labW + gap;
        g.text(ctx, g.clip(name, labW), x + pad, by + Math.floor(bh / 2) - g.mid(6), live ? 'cream' : 'dim');
        button(sx0, by, sq, '-', 'blue', `${id}:minus`, () => stepTo(-1), live && v > lo + 0.001);
        button(sx1, by, sq, '+', 'blue', `${id}:plus`, () => stepTo(1), live && v < hi - 0.001);
        const bx = sx0 + sq + gap, bw = sx1 - gap - bx, r = { x: bx, y: by, w: bw, h: bh };
        const pct = `${Math.round(v * 100)}%`, k = clamp((v - lo) / (hi - lo), 0, 1);
        g.rect(ctx, bx, by + bh - 6, bw, 3, 'rgba(20,16,30,0.55)');
        if (live) { g.rect(ctx, bx, by + bh - 6, Math.round(bw * k), 3, GOLD); g.rect(ctx, bx + Math.round((bw - 3) * k), by + bh - 8, 3, 7, '#8d6420'); }
        g.text(ctx, live ? pct : '', bx + Math.floor(bw / 2), by + Math.floor((bh - 7) / 2) - g.mid(6), 'cream', { align: 'center' });
        regions.push({ rect: r, kind: 'slider', label: `hudedit:${id}:slider` });
        if (live) E.btns.push({ rect: r, slide: (px) => set(lo + clamp((px - bx) / bw, 0, 1) * (hi - lo)) });
        button(rx, by, resetW, resetText, 'slate', `${id}:reset`, reset, canReset);
      };
      let by = y + 5 + lh * lines + 3;
      const s = sel ? shown(sel) : 1, lo = sel ? sizeStep(sel, 1, -99, E.draft.all, L) : SIZE_MIN;
      row(by, sel ? sel.name : 'No piece', s, lo, SIZE_MAX, 'piece', (v) => resize(E.sel, sizeStep(sel, v, 0, E.draft.all, base())), (n) => resize(E.sel, sizeStep(sel, s, n, E.draft.all, base())),
        () => put(E.sel, null), 'Reset piece', !!sel, !!(sel && E.draft.p[E.sel]));
      by += bh + gap;
      const setAll = (v) => { E.draft.all = clamp(Math.round(v / SIZE_STEP) / Math.round(1 / SIZE_STEP), ALL_MIN, ALL_MAX); };
      row(by, 'Whole HUD', E.draft.all, ALL_MIN, ALL_MAX, 'all', setAll, (n) => setAll(E.draft.all + n * SIZE_STEP), () => { E.draft = emptyProfile(); }, 'Reset all', true, !isEmptyProfile(E.draft));
      by += bh + gap;
      const half = Math.floor((w - 2 * pad - gap) / 2);
      button(x + pad, by, half, 'Cancel', 'slate', 'cancel', () => api.close(false));
      button(x + pad + half + gap, by, half, 'Done', 'forest', 'done', () => api.close(true));
    },
    down(p) {
      if (!E.on || !E.L) return;
      E.drag = null;
      const bt = E.btns.find((b) => inRect(b.rect, p.x, p.y));
      if (bt) { if (bt.slide) { E.drag = { slide: bt.slide }; bt.slide(p.x); } else bt.on(); return; }
      if (E.box && inRect(E.box, p.x, p.y)) { E.drag = { panel: true, dx: p.x - E.panel.x, dy: p.y - E.panel.y }; return; }
      if (E.sel && E.boxes[E.sel] && inRect(handle(E.sel), p.x, p.y)) {
        const c = corner(E.sel);
        E.drag = { size: E.sel, c, s0: shown(find(E.sel)), len: Math.max(4, Math.hypot(p.x - c.fx, p.y - c.fy)), ux: 0, uy: 0 };
        const l = Math.hypot(c.x - c.fx, c.y - c.fy) || 1; E.drag.ux = (c.x - c.fx) / l; E.drag.uy = (c.y - c.fy) / l;
        E.drag.len = Math.max(4, (p.x - c.fx) * E.drag.ux + (p.y - c.fy) * E.drag.uy);
        return;
      }
      // the smallest piece under the pointer, a few px of grace for a thin one
      const grace = base().touch ? 6 : 2;
      const hit = E.pieces.filter((q) => { const b = E.boxes[q.id], m = Math.min(b.w, b.h) < 16 ? grace : 0; return inRect({ x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m }, p.x, p.y); })
        .sort((a, b) => E.boxes[a.id].w * E.boxes[a.id].h - E.boxes[b.id].w * E.boxes[b.id].h)[0];
      E.sel = hit ? hit.id : null;
      if (hit) E.drag = { move: hit.id, dx: p.x - E.boxes[hit.id].x, dy: p.y - E.boxes[hit.id].y, x0: p.x, y0: p.y, live: false };
    },
    move(p) {
      const d = E.drag;
      if (!E.on || !d) return;
      if (d.slide) { d.slide(p.x); return; }
      if (d.panel) { E.panel = { x: p.x - d.dx, y: p.y - d.dy }; return; }
      const id = d.move || d.size, pc = find(id);
      if (!pc) return;
      if (d.move) {
        if (!d.live && Math.hypot(p.x - d.x0, p.y - d.y0) < (base().touch ? 5 : 2)) return;   // a press picks it, only a drag moves it
        d.live = true;
        const [x, y] = snap(id, p.x - d.dx, p.y - d.dy);
        put(id, entryAt(pc, x, y, own(id), E.draft.all, base()));
        return;
      }
      const c = d.c, len = (p.x - c.fx) * d.ux + (p.y - c.fy) * d.uy;
      const s = sizeStep(pc, d.s0 * Math.max(0.1, len / d.len), 0, E.draft.all, base());
      const q = placePiece(pc, { s }, E.draft.all, base());
      put(id, entryAt(pc, c.left ? c.fx - q.w : c.fx, c.up ? c.fy - q.h : c.fy, s, E.draft.all, base()));   // the far corner stays put
    },
    up() { E.drag = null; E.guide = []; },
  };
  return api;
}
