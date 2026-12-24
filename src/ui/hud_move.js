// Move and resize the HUD (hudmove, 2026-12-21: "make the hud size adjustable like custom to move them around?").
// Pure geometry: no canvas and no storage, so Node tests check it (qa/tests/hudmove.test.mjs).
//
//   hudPieces(L)            the pieces of a layout (layout.js hudLayout or tome/layout.js tomeLayout): id, name, box (HUD px),
//                           the screen edge each one hangs from, and the smallest size it may take
//   applyHud(L, profile)    the layout with the player's changes. With no changes it returns L itself, untouched.
//                           Otherwise: L.base (the plain layout, which the drawing code goes on using), L.xf[id] =
//                           { s, dx, dy } (a point p of the piece lands at p * s + d), L.boxes[id], and every classic
//                           field (bar, cluster, minimap...) at its new place for the modules that read them.
//   entryAt(...)            what to store for a piece dropped at a spot
//   cleanLayouts(raw)       options.hudLayout made safe: anything unreadable falls back to the default layout
//
// Stored (options.hudLayout, on the device, never in the hero save):
//   { v: 1, pc: P, phone: P, pc_pixel: P, phone_pixel: P }   the Grand tome and the pixel HUD (Lantern, Classic) have
//                                                             different pieces, so each keeps its own
//   P = { all: 1, p: { <id>: { s: 1.2, h: 'l'|'c'|'r', v: 't'|'m'|'b', x, y } } }
// x and y are the distance from that screen edge (or the middle) to the same edge (or the middle) of the piece, in the
// layout's own units, so another window size or a turned phone keeps the piece by its edge; the box is then always
// clamped whole onto the screen.

export const SIZE_MIN = 0.7, SIZE_MAX = 1.5, SIZE_STEP = 0.05;   // one piece
export const ALL_MIN = 0.7, ALL_MAX = 1.2;                        // the whole HUD (past 1.2 the frames run into each other)
export const PROFILES = ['pc', 'phone', 'pc_pixel', 'phone_pixel'];
export const profileKey = (touch, tome) => `${touch ? 'phone' : 'pc'}${tome ? '' : '_pixel'}`;
const IDS = new Set(['player', 'buffs', 'party', 'target', 'minimap', 'mapbtns', 'quest', 'bar', 'orbs', 'acts', 'menu', 'chatbtn', 'chat', 'cast', 'xp', 'dash', 'leave']);   // dash, leave: peydoor 2026-12-23

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const step = (v) => Math.round(Math.round(v / SIZE_STEP) * SIZE_STEP * 100) / 100;
const union = (...rs) => {
  const l = rs.filter(Boolean), x = Math.min(...l.map((r) => r.x)), y = Math.min(...l.map((r) => r.y));
  return { x, y, w: Math.max(...l.map((r) => r.x + r.w)) - x, h: Math.max(...l.map((r) => r.y + r.h)) - y };
};

export const emptyProfile = () => ({ all: 1, p: {} });
export const isEmptyProfile = (P) => !P || (P.all === 1 && !Object.keys(P.p).length);

/** One stored profile made safe (unknown pieces and unreadable numbers are dropped). */
export function cleanProfile(raw) {
  const out = emptyProfile();
  if (!isObj(raw)) return out;
  if (num(raw.all)) out.all = step(clamp(raw.all, ALL_MIN, ALL_MAX));
  if (isObj(raw.p)) for (const [id, e] of Object.entries(raw.p)) {
    if (!IDS.has(id) || !isObj(e)) continue;
    const o = {};
    if (num(e.s)) { const s = step(clamp(e.s, SIZE_MIN, SIZE_MAX)); if (s !== 1) o.s = s; }
    if (num(e.x) && num(e.y) && ['l', 'c', 'r'].includes(e.h) && ['t', 'm', 'b'].includes(e.v)) Object.assign(o, { h: e.h, v: e.v, x: clamp(e.x, -9999, 9999), y: clamp(e.y, -9999, 9999) });
    if (Object.keys(o).length) out.p[id] = o;
  }
  return out;
}
/** options.hudLayout made safe: { v, pc, phone, pc_pixel, phone_pixel }. */
export function cleanLayouts(raw) {
  const ok = isObj(raw) && raw.v === 1;
  return { v: 1, ...Object.fromEntries(PROFILES.map((k) => [k, cleanProfile(ok ? raw[k] : null)])) };
}

/** Layout units to HUD px: the tome's design px, or HUD px on the pixel HUD. */
const unit = (L) => (L.tome ? L.tome.k : 1);

/**
 * The pieces of a plain layout: [{ id, name, box, h, v, min, gmin }]. h, v: the edge it hangs from. min: the smallest
 * size that keeps its buttons pressable (44 css px on a phone). gmin: how far "Whole HUD" may shrink it (a phone's
 * buttons keep their size, and what sits beside them keeps its place). chatBig: the co-op chat window is in the chat's
 * place and needs more room.
 */
export function hudPieces(L, { chatBig = false } = {}) {
  const out = [];
  const add = (id, name, box, h, v, o = {}) => out.push({ id, name, box, h, v, min: SIZE_MIN, gmin: SIZE_MIN, ...o });
  const chatBox = (b) => (chatBig && !L.touch ? union(b, { x: L.chat.x, y: L.chat.bottom - 150, w: 250, h: 150 }) : b);
  if (L.tome) {
    const { d, k } = L.tome, R = (r) => ({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k });
    const ribbon = d.zsub ? { ...d.ribbon, h: d.zsub.y + 16 - d.ribbon.y } : d.ribbon;
    const quest = (h) => R({ x: d.quest.x, y: d.quest.y, w: d.quest.w, h });
    if (!L.touch) {
      add('player', 'Your frame', R(d.player), 'l', 't');
      add('buffs', 'Buffs', R({ x: d.buffs.x, y: d.buffs.y - 3, w: 10 * 42 - 8, h: d.buffs.size + 20 }), 'l', 't');
      add('party', 'Party frames', R({ x: d.party(0).x, y: d.party(0).y, w: 290 + 90, h: d.party(2).y + 56 - d.party(0).y }), 'l', 't');
      add('target', 'Target and boss', R(union(d.target, { x: d.tcast.x, y: d.tcast.y, w: d.tcast.w, h: d.tcast.h + 4 })), 'c', 't');
      const side = 17;   // the book, glyph and tracking buttons left of the map (prof_ui.js, glyph_ui.js: HUD px)
      add('minimap', 'Minimap', union(R(d.mm), R(ribbon), { x: L.minimap.x - side, y: L.minimap.y, w: side, h: L.minimap.h }), 'r', 't');
      add('quest', 'Quests', quest(200), 'r', 't');
      add('bar', 'Skill bar and orbs', R({ x: d.act.x, y: d.act.y, w: d.act.w, h: 196 }), 'c', 'b');
      add('xp', 'XP bar', R({ x: d.xp.x - 2, y: d.xp.y - 4, w: d.xp.w + 4, h: d.xp.h + 8 }), 'c', 'b');
      add('cast', 'Cast bar', R({ x: d.cast.x - 3, y: d.cast.y - 3, w: d.cast.w + 6, h: d.cast.h + 6 }), 'c', 'b');
      add('chat', 'Chat', chatBox(R(d.chat)), 'l', 'b');
      add('menu', 'Menu and new loot', R(union(d.loot, ...d.micro)), 'r', 'b');
      add('leave', 'Leave dungeon', R(d.leave), 'r', 't');   // peydoor: shown only in a dungeon or cave
    } else {
      const port = d.portrait, need = (px) => ({ min: Math.max(SIZE_MIN, Math.ceil((44 / px) * 20 - 0.001) / 20) });
      add('player', 'You', R(d.player), 'l', 't');
      add('buffs', 'Buffs', R({ x: d.buffs.x, y: d.buffs.y - 3, w: 8 * 29, h: d.buffs.size + 17 }), 'l', 't');
      add('party', 'Party', R({ x: d.party(0).x, y: d.party(0).y, w: 156 + 6 + 72, h: d.party(2).y + 34 - d.party(0).y }), 'l', 't');
      add('target', 'Target', R(union(d.target, d.tcast)), port ? 'l' : 'c', 't');
      add('minimap', 'Map', R(union(d.mm, ribbon)), 'r', 't');
      add('mapbtns', 'Map buttons', R(union(...d.mapBtns)), 'r', 't', { ...need(44), gmin: 1 });
      add('quest', 'Quests', quest(110), port ? 'l' : 'r', 't', { gmin: 0.85 });
      add('bar', 'Skills', R(d.skills), 'r', 'b', { ...need(d.slots[0].w), gmin: 1 });
      add('orbs', 'Orbs', R(union(d.orbL, d.orbR)), 'r', 'b', { gmin: 1 });
      add('acts', 'Attack', R(union(...d.acts, d.mount)), 'r', 'b', { ...need(d.acts[0].w), gmin: 1 });
      add('menu', 'Menu', R(d.tray), 'l', 'b', { ...need(d.tray.w), gmin: 1 });
      add('chatbtn', 'Chat', R(d.chatBtn), 'l', 'b', { ...need(d.chatBtn.w), gmin: 1 });
      add('chat', 'Chat lines', R(d.chatBody), 'l', 'b', { gmin: 1 });
      add('cast', 'Cast bar', R({ x: d.cast.x - 3, y: d.cast.y - 3, w: d.cast.w + 6, h: d.cast.h + 6 }), port ? 'r' : 'c', port ? 'b' : 't');
      add('xp', 'XP bar', R({ x: 0, y: d.xp.y, w: d.xp.w, h: d.xp.h }), 'c', 'b');
      add('dash', 'Dash', R(d.dash), 'r', 'b', { ...need(d.dash.w), gmin: 1 });                  // peydoor
      add('leave', 'Leave dungeon', R(d.leave), 'r', 't', { ...need(d.leave.h), gmin: 1 });     // peydoor: only in a dungeon or cave
    }
    return out;
  }
  const T = L.touch, p0 = L.party(0), p2 = L.party(2);
  add('player', T ? 'You' : 'Your frame', { ...L.player }, 'l', 't');
  add('buffs', 'Buffs', { x: L.buffs.x, y: L.buffs.y, w: (T ? 8 : 12) * 16, h: 23 }, 'l', 't');
  add('party', T ? 'Party' : 'Party frames', { x: p0.x, y: p0.y, w: p0.w + (T ? 40 : 58), h: p2.y + p2.h - p0.y }, 'l', 't');
  // the boss frame is wider than the target frame and one line taller (boss_hud.js); the foe's cast sits under it
  add('target', T ? 'Target' : 'Target and boss', union({ ...L.target, w: L.target.w + (T ? 70 : 96), h: L.target.h + 12 }, { x: L.targetCast.x, y: L.targetCast.y, w: L.targetCast.w, h: 18 }), 'l', 't');
  const side = T ? 0 : 17;
  add('minimap', T ? 'Map' : 'Minimap', union(L.zoneLabel, L.minimap, { x: L.minimap.x - side, y: L.minimap.y, w: side, h: L.minimap.h }), 'r', 't');
  if (L.mapBtns) add('mapbtns', 'Map buttons', union(...L.mapBtns), 'r', 't', { min: 1, gmin: 1 });
  add('quest', 'Quests', { x: L.tracker.x, y: L.tracker.y, w: L.tracker.w, h: T ? 60 : 120 }, 'r', 't', T ? { gmin: 1 } : {});
  if (T) add('bar', 'Skills', union(...L.cluster, L.mountBtn), 'r', 'b', { min: 1, gmin: 1 });
  else add('bar', 'Skill bar', union(...L.bar), 'c', 'b');
  add('cast', 'Cast bar', { x: L.cast.x - 2, y: L.cast.y - 12, w: L.cast.w + 4, h: 22 }, 'c', 'b', T ? { gmin: 1 } : {});
  add('xp', 'XP bar', { x: 0, y: L.xp.y - 3, w: L.W, h: 13 }, 'c', 'b');
  add('chat', 'Chat', chatBox({ x: L.chat.x, y: L.chat.bottom - (T ? 42 : 72), w: L.chat.w, h: T ? 42 : 90 }), 'l', 'b', T ? { gmin: 1 } : {});
  if (T) add('menu', 'Menu', { ...L.menuTray }, 'l', 't', { min: 1, gmin: 1 });
  return out;
}

/** "Whole HUD" as one piece takes it. The tome is laid out again at that size (tomeLayout scale), so its pieces stay at 1;
 *  only a phone's shrinking is done here, piece by piece, because its buttons must stay pressable. */
export function groupScale(piece, all, L) {
  const a = L.tome ? (L.touch ? Math.min(1, all) : 1) : all;
  return Math.max(a, Math.min(1, piece.gmin));
}
/** The scale a piece is drawn at: its own size times the whole HUD's, pressable and never bigger than the screen. */
export function pieceScale(piece, e, all, L) {
  const s = Math.max(((e && e.s) || 1) * groupScale(piece, all, L), piece.min);
  return Math.min(s, L.W / piece.box.w, L.H / piece.box.h);
}
const offOf = (a, len, size, screen) => (a === 'l' || a === 't' ? len : a === 'r' || a === 'b' ? screen - size - len : len + size / 2 - screen / 2);
const posOf = (a, off, size, screen) => (a === 'l' || a === 't' ? off : a === 'r' || a === 'b' ? screen - size - off : screen / 2 + off - size / 2);

/** Where a piece goes: { s, x, y, w, h } in HUD px, always whole on the screen. */
export function placePiece(piece, e, all, L) {
  const B = piece.box, U = unit(L), g = groupScale(piece, all, L), s = pieceScale(piece, e, all, L);
  const moved = !!(e && e.h), h = moved ? e.h : piece.h, v = moved ? e.v : piece.v;
  const ox = (moved ? e.x * U : offOf(h, B.x, B.w, L.W)) * g, oy = (moved ? e.y * U : offOf(v, B.y, B.h, L.H)) * g;
  const w = B.w * s, hh = B.h * s;
  return { s, w, h: hh, x: clamp(posOf(h, ox, w, L.W), 0, Math.max(0, L.W - w)), y: clamp(posOf(v, oy, hh, L.H), 0, Math.max(0, L.H - hh)) };
}
/** The entry to store for a piece whose drawn box now starts at (x, y) with its own size `own` (1 = as designed). */
export function entryAt(piece, x, y, own, all, L) {
  const U = unit(L), g = groupScale(piece, all, L), s = pieceScale(piece, { s: own }, all, L);
  const w = piece.box.w * s, hh = piece.box.h * s;
  x = clamp(x, 0, Math.max(0, L.W - w)); y = clamp(y, 0, Math.max(0, L.H - hh));
  const cx = (x + w / 2) / L.W, cy = (y + hh / 2) / L.H;
  const h = cx < 0.36 ? 'l' : cx > 0.64 ? 'r' : 'c', v = cy < 0.36 ? 't' : cy > 0.64 ? 'b' : 'm';
  const r2 = (n) => Math.round(n * 100) / 100;
  return { ...(own !== 1 ? { s: own } : {}), h, v, x: r2(offOf(h, x, w, L.W) / U / g), y: r2(offOf(v, y, hh, L.H) / U / g) };
}
/** The next size of a piece `n` steps up or down, kept inside the limits (a phone's buttons stop at 44 css px). */
export function sizeStep(piece, own, n, all, L) {
  const g = groupScale(piece, all, L);
  return clamp(step((own || 1) + n * SIZE_STEP), Math.max(SIZE_MIN, step(piece.min / g)), SIZE_MAX);
}

const xfRect = (X, r) => (r && X ? { ...r, x: r.x * X.s + X.dx, y: r.y * X.s + X.dy, ...(r.w != null ? { w: r.w * X.s } : {}), ...(r.h != null ? { h: r.h * X.s } : {}) } : r);
export { xfRect };

/** A phone's open menu buttons around a moved menu button: rows of `cols`, above or below it, toward the open side. */
export function menuRows(tray, ids, W, H, gap, cols) {
  const m = tray.w, p = m + gap, rows = Math.ceil(ids.length / cols), up = tray.y - rows * p >= 0 || tray.y > H - tray.y - tray.h;
  const right = tray.x + cols * p - gap <= W || tray.x < W - tray.x - m;
  const boxes = ids.map((id, i) => ({ id, x: tray.x + (right ? 1 : -1) * (i % cols) * p, y: up ? tray.y - (Math.floor(i / cols) + 1) * p : tray.y + tray.h + gap + Math.floor(i / cols) * p, w: m, h: m }));
  // slid whole onto the screen when neither side has the room
  const x0 = Math.min(...boxes.map((b) => b.x)), x1 = Math.max(...boxes.map((b) => b.x + m)), y0 = Math.min(...boxes.map((b) => b.y)), y1 = Math.max(...boxes.map((b) => b.y + m));
  const sx = x0 < 0 ? -x0 : x1 > W ? Math.max(-x0, W - x1) : 0, sy = y0 < 0 ? -y0 : y1 > H ? Math.max(-y0, H - y1) : 0;
  return boxes.map((b) => ({ ...b, x: b.x + sx, y: b.y + sy }));
}

/** The layout L with the player's changes (a clean profile). Nothing changed: L itself. */
export function applyHud(L, P, opts = {}) {
  if (isEmptyProfile(P) || (L.tome && (P.all >= 1 || !L.touch) && !Object.keys(P.p).length)) return L;
  const xf = {}, boxes = {}, U = unit(L);
  for (const pc of hudPieces(L, opts)) {
    const e = P.p[pc.id], q = placePiece(pc, e, P.all, L);
    const same = !e && Math.abs(q.s - 1) < 1e-6 && groupScale(pc, P.all, L) === 1;
    boxes[pc.id] = same ? pc.box : { x: q.x, y: q.y, w: q.w, h: q.h };
    if (same) continue;
    const X = { s: Math.abs(q.s - 1) < 1e-6 ? 1 : q.s, dx: q.x - pc.box.x * q.s, dy: q.y - pc.box.y * q.s, moved: !!(e && e.h) };
    if (!L.tome && X.s === 1) { X.dx = Math.round(X.dx); X.dy = Math.round(X.dy); }   // the pixel HUD stays on whole pixels
    xf[pc.id] = X;
  }
  const at = (id, r) => xfRect(xf[id], r), has = (id) => !!xf[id];
  // the plain layout the drawing code uses, with what must follow the move: how many quest lines still fit under the page
  const base = { ...L };
  if (has('quest')) {
    const X = xf.quest, line = L.tome ? (L.touch ? 15 : 19) * U : 11, top = (L.tracker.y * X.s + X.dy);
    const fit = Math.max(2, Math.floor((L.H - top - (L.tome ? 60 * U : 34) * X.s) / (line * X.s)));
    const n = Math.min(fit, L.tracker.maxLines);
    base.tracker = { ...L.tracker, maxLines: n };
    if (L.tome) base.tome = { ...L.tome, d: { ...L.tome.d, questLines: n } };
  }
  const out = { ...base, custom: true, base, xf, boxes };
  // the frames as the floating cards read them (chips and cards open under or beside a frame): kept to the upper part
  const high = (r, max) => (r ? { ...r, x: Math.min(r.x, Math.max(0, L.W - r.w - (L.touch ? 0 : 110))), y: Math.min(r.y, L.H * max) } : r);
  out.player = has('player') ? high(at('player', L.player), 0.45) : L.player;
  out.target = has('target') ? high(at('target', L.target), 0.3) : L.target;
  if (has('party')) out.party = (i) => { const r = at('party', L.party(i)); return i > 2 && r.y + 24 > L.H ? at('party', L.party(-1)) : r; };   // 3: the co-op bar's row
  out.buffs = at('buffs', L.buffs); out.targetCast = at('target', L.targetCast); out.threat = at('target', L.threat);
  out.zoneLabel = at('minimap', L.zoneLabel); out.minimap = at('minimap', L.minimap);
  out.tracker = has('quest') ? { ...at('quest', base.tracker), ...(L.tracker.header ? { header: at('quest', L.tracker.header) } : {}) } : L.tracker;
  out.bar = has('bar') ? L.bar.map((r) => at('bar', r)) : L.bar;
  if (has('chat')) out.chat = { ...L.chat, x: at('chat', L.chat).x, w: L.chat.w * xf.chat.s, bottom: L.chat.bottom * xf.chat.s + xf.chat.dy };
  if (L.cluster) out.cluster = L.cluster.map((b) => at(L.tome && !b.slot ? 'acts' : 'bar', b));
  if (L.mountBtn) out.mountBtn = at(L.tome ? 'acts' : 'bar', L.mountBtn);
  if (L.dashBtn) out.dashBtn = at('dash', L.dashBtn);       // peydoor
  if (L.leaveBtn) out.leaveBtn = at('leave', L.leaveBtn);   // peydoor
  if (L.mapBtns) out.mapBtns = L.mapBtns.map((b) => at('mapbtns', b));
  if (L.chatBtn) out.chatBtn = at('chatbtn', L.chatBtn);
  if (L.micro) out.micro = L.micro.map((b) => at('menu', b));
  if (L.menuTray && has('menu')) {
    const X = xf.menu, t = out.menuTray = at('menu', L.menuTray);
    out.menuBar = menuRows(t, L.menuBar.map((b) => b.id), L.W, L.H, L.tome ? 4 * U * X.s : 0, 4);
    if (L.tome) {   // the painter draws them in the piece's own space
      const d = { ...base.tome.d, menu: out.menuBar.map((b) => ({ id: b.id, x: (b.x - X.dx) / X.s / U, y: (b.y - X.dy) / X.s / U, w: b.w / X.s / U, h: b.h / X.s / U })) };
      base.tome = out.tome = { ...base.tome, d };
    }
  } else if (L.tome) out.tome = base.tome;
  // what sits low in the middle holds up the prompts, the boss card and the panels: only pieces still down there count
  const low = (b) => !!b && b.y > L.H * 0.55, mid = (b) => b.x < L.W * 0.68 && b.x + b.w > L.W * 0.32;
  out.barTop = low(boxes.bar) && L.bar.length ? out.bar[0].y : L.H - 46;
  const castUp = low(boxes.cast) || (L.tome && L.touch);
  out.cast = has('cast') && castUp && !xf.cast.moved ? at('cast', L.cast) : { ...L.cast, y: Math.min(L.cast.y, out.barTop - 10) };
  // the pixel HUD's prompts sit about 100 px over the bottom edge: a bar (or a phone's buttons) moved there lifts them
  const lifted = L.promptY == null && ['bar', 'cast'].some((id) => has(id) && mid(boxes[id]) && boxes[id].y < L.H - (L.touch ? 50 : 85) && boxes[id].y + boxes[id].h > L.H * (L.touch ? 0.55 : 0.64));
  if (L.promptY != null || lifted) {
    const tops = ['bar', 'orbs', 'acts', 'cast'].map((id) => boxes[id]).filter((b) => b && mid(b) && b.y > L.H * 0.33 && b.y + b.h > L.H * 0.55).map((b) => b.y - 4);
    const from = L.promptY != null && L.touch && !has('acts') && !has('cast') ? L.promptY : L.H - 44;
    out.promptY = clamp(Math.min(from, ...tops), L.H * 0.3, L.H - 20);
    if (!lifted && !has('bar') && !has('cast') && !has('orbs') && !has('acts')) out.promptY = L.promptY;
  }
  return out;
}
