// HUD and menu geometry on the 640x360 HUD layer (CONTRACTS section 10). Pure: no canvas, so Node tests check it.
// Desktop numbers are the approved mockups' (D:\LQOnline\mockups\build_stills.py). The touch layout is the compact
// phone HUD (DESIGN section 1, "Phone"); its hit areas are at least `minHit` HUD px (44 css px, see hitPx()).

export const W = 640, H = 360;

/** HUD px that make 44 css px: cssPerHud = renderer base scale / devicePixelRatio. */
export function hitPx(cssPerHud) { return Math.ceil(44 / Math.max(0.25, cssPerHud || 1)); }

// 8 skill slots (BUILDS_2 open question 4, Scott 2026-11-19 "yes to all"): keys 1 to 8 on desktop, 8 buttons on a phone
export const BAR = { n: 8, sz: 26, gap: 3, y: 318 };

/**
 * ccphone (BACKLOG 233, Scott 2026-12-24 "Can't see on the left"): the safe area's insets in HUD px on a layer that
 * still covers them. In play the renderer's touch layout already keeps the HUD layer out of the notch, the rounded
 * corners and the home bar (camera.js layoutFor, view.inset); the title screens' layer covers the whole screen so their
 * art fills the notch strips (main.js), and a screen drawn there that reaches its edges (New Character on a phone)
 * keeps its controls inside these. l: the renderer's layout (ox, oy, base, hudW, hudH); ins: the device px insets the
 * layer does not already exclude ({ l, t, r, b }, or null); devW, devH: the canvas. Pure.
 */
export function safeInsetHud(l, ins, devW, devH) {
  const out = { l: 0, t: 0, r: 0, b: 0 };
  if (!l || !ins || !(l.base > 0) || !l.hudW || !l.hudH) return out;
  const ox = l.ox || 0, oy = l.oy || 0, b = l.base;
  out.l = Math.max(0, Math.ceil(((ins.l || 0) - ox) / b));
  out.t = Math.max(0, Math.ceil(((ins.t || 0) - oy) / b));
  out.r = Math.max(0, Math.ceil((ox + l.hudW * b - (devW - (ins.r || 0))) / b));
  out.b = Math.max(0, Math.ceil((oy + l.hudH * b - (devH - (ins.b || 0))) / b));
  return out;
}

export function hudLayout({ touch = false, minHit = 15, W: LW = W, H: LH = H } = {}) {
  if (!touch) return desktopLayout(LW, LH);
  return touchLayout(minHit, LW, LH);
}

/**
 * The desktop HUD on a layer of LW x LH HUD px (at least 640x360). At 640x360 every box is the approved stills'
 * (D:\LQOnline\mockups\build_stills.py). On a wider or taller layer (the 3D renderer fills the window, Scott
 * 2026-11-21: "there's still room around the border to spread these out") each box keeps its distance from its own
 * edge: frames top left, zone label + minimap + tracker top right, the bar and cast bar bottom centre, the XP bar along
 * the bottom edge, chat bottom left. Menu windows stay 640x360 designs centred on the layer (ui.js `centred`).
 */
function desktopLayout(LW, LH) {
  const W = Math.max(640, LW | 0), H = Math.max(360, LH | 0);
  const dy = H - 360;                            // how much taller than the 640x360 design
  const tw = BAR.n * BAR.sz + (BAR.n - 1) * BAR.gap;
  const bx = Math.floor((W - tw) / 2);
  const barY = BAR.y + dy;
  return {
    touch: false, W, H,
    player: { x: 4, y: 4, w: 194, h: 46 },
    // group play (src/ui/group_ui.js): your buff row under the player frame pushes the party frames down a row
    party: (i) => ({ x: 4, y: 77 + i * 35, w: 150, h: 32 }),
    target: { x: 204, y: 4, w: 150, h: 34 },
    buffs: { x: 6, y: 53 }, targetCast: { x: 204, y: 40, w: 150 }, threat: { x: 358, y: 4 },
    zoneLabel: { x: W - 100, y: 4, w: 96, h: 13 },
    minimap: { x: W - 100, y: 18, w: 96, h: 64 },
    tracker: { x: W - 188, y: 86, w: 184, maxLines: 16 + Math.floor(dy / 11) },
    bar: Array.from({ length: BAR.n }, (_, i) => ({ slot: i + 1, x: bx + i * (BAR.sz + BAR.gap), y: barY, w: BAR.sz, h: BAR.sz })),
    cast: { x: Math.floor((W - 150) / 2), y: 296 + dy, w: 150 },
    xp: { y: 350 + dy },
    chat: { x: 4, w: 184, lines: 6, bottom: 296 + dy },
    menuBar: null, cluster: null,
  };
}

export const MENU_IDS = ['character', 'bags', 'quests', 'talents', 'map', 'help', 'menu'];

/**
 * The phone's open menu tray (uiwin): the buttons in a row just under the tray button, as many per row as stay clear
 * of `avoid` (the minimap, its small buttons, the tracker heading, the thumb cluster), wrapping to a second row on a
 * narrow screen. Every button keeps the full `m` HUD px (44 css px).
 */
export function trayRow(ids, tray, m, avoid = []) {
  const y0 = tray.y + tray.h + 2;
  const place = (cols) => ids.map((id, i) => ({ id, x: tray.x + (i % cols) * m, y: y0 + Math.floor(i / cols) * m, w: m, h: m }));
  for (let cols = ids.length; cols > 1; cols--) {
    const row = place(cols);
    if (!row.some((b) => avoid.some((a) => a && rectsHit(a, b)))) return row;
  }
  return place(1);
}
const rectsHit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const overlapArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Window cascade (uiwin, look-dev rescore row 15: the Quest Log opened on top of Bags and hid it). Where a newly
 * opened window of `rect` goes, as an offset { x, y } from its own spot, given the rects of the windows already open
 * (`others`) and the area it may use (`bounds`, the whole HUD layer). In order of weight:
 *   1. no older window is hidden whole; each keeps its close box (the top right corner) in sight, then most of its
 *      title bar (the top `bar` px), so it can be seen for what it is and closed,
 *   2. as little of the older windows covered as can be,
 *   3. as short a move as can be (a window with nothing under it stays exactly where it was).
 * Pure, so qa/tests check it; the offset is whole HUD px.
 */
export function cascadeSpot(rect, others = [], bounds = { x: 0, y: 0, w: W, h: H }, { bar = 22, step = 4, under = [], soft = [] } = {}) {
  const live = others.filter((o) => o && o.w > 0 && o.h > 0);
  if (!live.some((o) => rectsHit(o, rect))) return { x: 0, y: 0 };
  // `under`: windows drawn over this one (an older window making room): its own close box and title count the same way.
  // `soft`: HUD boxes (your frame, the minimap, the bar) it would rather not cover, each px worth a window's
  const xs = range(bounds.x - rect.x, bounds.x + bounds.w - rect.x - rect.w, step);
  const ys = range(bounds.y - rect.y, bounds.y + bounds.h - rect.y - rect.h, step);
  let best = null;
  for (const dx of xs) for (const dy of ys) {
    const r = { x: rect.x + dx, y: rect.y + dy, w: rect.w, h: rect.h };
    let lost = 0, area = 0;
    for (const o of live) {
      const t = { x: o.x, y: o.y, w: o.w, h: Math.min(bar, o.h) };
      const close = { x: o.x + o.w - Math.min(26, o.w), y: o.y, w: Math.min(26, o.w), h: t.h };
      if (rectsHit(r, close)) lost += 2;
      if (overlapArea(r, t) * 2 > t.w * t.h) lost += 1;
      if (overlapArea(r, o) >= o.w * o.h) lost += 4;   // never all of it
      area += overlapArea(r, o);
    }
    lost += titleLost(r, under, bar);
    for (const h of soft) if (h) area += overlapArea(r, h);
    const cost = area + 40 * (Math.abs(dx) + Math.abs(dy));
    if (!best || lost < best.lost || (lost === best.lost && cost < best.cost)) best = { x: dx, y: dy, lost, cost };
  }
  return best ? { x: best.x, y: best.y } : { x: 0, y: 0 };
}

/** How badly the windows in `over` hide `r`'s top: 2 for its close box (top right), 1 for most of its title bar. */
function titleLost(r, over, bar = 22) {
  const t = { x: r.x, y: r.y, w: r.w, h: Math.min(bar, r.h) };
  const close = { x: r.x + r.w - Math.min(26, r.w), y: r.y, w: Math.min(26, r.w), h: t.h };
  let lost = 0;
  if (over.some((o) => rectsHit(o, close))) lost += 2;
  if (over.some((o) => overlapArea(o, t) * 2 > t.w * t.h)) lost += 1;
  if (over.some((o) => overlapArea(o, r) >= r.w * r.h)) lost += 4;
  return lost;
}

/**
 * Cascade with room made (uiwin): the new window takes its cascadeSpot, then each older window it still overlaps may
 * slide toward the layer edge if that uncovers more of it (Bags slides right to sit beside a Quest Log on a wide
 * screen). `olders`: [{ id, rect }] in drawing order; `soft`: HUD boxes to keep clear where it costs little. Returns { spot: {x, y}, moves: { id: {x, y} } } (offsets).
 */
export function cascadePlace(rect, olders = [], bounds = { x: 0, y: 0, w: W, h: H }, soft = []) {
  const spot = cascadeSpot(rect, olders.map((o) => o.rect), bounds, { soft });
  const placed = { ...rect, x: rect.x + spot.x, y: rect.y + spot.y };
  const moves = {};
  const now = olders.map((o) => ({ id: o.id, rect: { ...o.rect } }));
  for (const o of now) {
    if (!overlapArea(o.rect, placed)) continue;
    const rest = [placed, ...now.filter((x) => x !== o).map((x) => x.rect)];
    const d = cascadeSpot(o.rect, rest, bounds, { under: [placed], soft });
    const moved = { ...o.rect, x: o.rect.x + d.x, y: o.rect.y + d.y };
    // it moves only when that is better for it (its close box and title, then how much of it is covered) and leaves
    // the new window's close box alone
    const bad = (r) => [titleLost(r, [placed]), overlapArea(r, placed)];
    const [l0, a0] = bad(o.rect), [l1, a1] = bad(moved);
    const sib = (r) => rest.slice(1).reduce((n, x) => n + overlapArea(r, x), 0);   // never onto another older window
    if ((d.x || d.y) && (l1 < l0 || (l1 === l0 && a1 < a0)) && sib(moved) <= sib(o.rect) && !rectsHit(moved, { x: placed.x + placed.w - 26, y: placed.y, w: 26, h: 22 })) {
      moves[o.id] = d; o.rect = moved;
    }
  }
  return { spot, moves };
}
/** Whole steps from a to b (both included, and 0 when it lies between them); [0] when the window cannot move. */
function range(a, b, step) {
  if (b < a) return [0];
  const out = new Set([Math.round(a), Math.round(b)]);
  for (let v = Math.ceil(a / step) * step; v <= b; v += step) out.add(v);
  if (a <= 0 && b >= 0) out.add(0);
  return [...out];
}

/** Where a 640x360 window design sits on a layer of LW x LH (centred, whole pixels; 0, 0 on a 640x360 layer). */
export function designOrigin(LW = W, LH = H) {
  return { x: Math.max(0, Math.floor((LW - W) / 2)), y: Math.max(0, Math.floor((LH - H) / 2)) };
}

/**
 * The phone HUD on a layer of any size (fix wave 2026-11-19, CRITIQUE_1 item 8): the layer follows the screen aspect,
 * so every box is placed from the edges. Frames top left, menu buttons along the top, minimap and tracker top right,
 * the ability cluster bottom right, a 3-line log bottom left. Hit areas are at least `minHit` HUD px (44 css px).
 */
function touchLayout(minHit, LW, LH) {
  const W = LW, H = LH;
  const m = Math.max(minHit, 24);
  const mmW = 64, mmH = 44;
  // hud390 (BACKLOG row 24): on a portrait phone (390 css wide = 234 HUD px) a tray at x 160 sat on the zone name and
  // the minimap's top left corner. When it would, the tray moves left to just clear the minimap column and the player
  // and target frames narrow to end before it (frames draw from r.w, so they shrink cleanly)
  const mmX = W - 4 - mmW;
  const mbX = Math.min(160, mmX - 2 - m), mbY = 2;
  const frameW = Math.min(150, Math.max(100, mbX - 2 - 4));
  // uiwin (look-dev rescore row 17): the seven menu buttons covered the top of a phone. One tray button now sits on the
  // top edge; a tap opens the seven as a row under it (menuBar, placed below once the right-hand column is known)
  const tray = { id: 'tray', x: mbX, y: mbY, w: m, h: m };
  // cluster: 8 skills, Attack, Talk and Next Target on two rows, anchored to the lower right. Skills 1 to 6 keep their
  // old spots under the thumb (1 to 3 on top, 4 to 6 below), Talk and Next beside them; 7 sits over Attack and 8 at the
  // outer end of the bottom row, so the cluster is six buttons wide and two tall
  const p = m, right = W - 4, bottom = H - 14;
  const pos = [
    ['slot1', 3, 1], ['slot2', 2, 1], ['slot3', 1, 1], ['slot4', 3, 2], ['slot5', 2, 2], ['slot6', 1, 2],
    ['interact', 0, 1], ['next_target', 0, 2], ['slot7', -1, 1], ['attack', -1, 2], ['slot8', -2, 2],
  ];
  const cluster = pos.map(([id, col, row]) => ({ id, x: right - (4 - col) * p, y: bottom - (3 - row) * p, w: p, h: p }))
    .map((b) => ({ ...b, slot: /^slot(\d)$/.test(b.id) ? Number(b.id.slice(4)) : null }));
  const clusterTop = bottom - 2 * p;
  // the three small buttons that sat left of the minimap (professions, tracking, glyphs) ran into the menu buttons on
  // phones (Scott 2026-11-24, screenshot): they now sit in a row under the minimap, right aligned, and the tracker
  // starts below them. mapBtns[0] is the profession book, [1] the glyph stone, [2] tracking (shown only
  // once you gather, so it goes on the outer end and leaves no gap).
  const sb = Math.max(18, Math.min(28, minHit || 18));
  const mbRowY = 15 + mmH + 3;
  const mapBtns = [0, 1, 2].map((i) => ({ id: ['prof_book', 'glyph_book', 'prof_track'][i], x: W - 4 - (i + 1) * sb - i * 3, y: mbRowY, w: sb, h: sb }));
  const trY = mbRowY + sb + 3;
  const trackerHead = { x: W - 4 - 150, y: trY, w: 150, h: Math.max(16, Math.min(m, 24)) };
  const mb = trayRow(MENU_IDS, tray, m, [...mapBtns, trackerHead, { x: W - 4 - mmW, y: 2, w: mmW, h: 13 + mmH }, ...cluster]);
  // group play (src/ui/group_ui.js): your buffs right of your frame under the menu buttons, the foe's cast and the
  // threat warning right of the target frame. hudfix2 (backlog 26): on a portrait phone that spot (x 158, a 150 wide
  // cast bar) ran over the minimap column and off the screen, so there they stack in the left column instead: the
  // foe's cast and the threat under the target frame (clear of a boss frame, 12 px taller), then your buffs, and the
  // party frames step down below them. Landscape keeps the old spots
  const side = 158 + 150 <= mmX - 2;
  const gy = 40 + 34 + 12 + 2;                       // under the target frame, or the taller boss frame (boss_hud.js)
  const grp = side
    ? { buffs: { x: 158, y: mbY + m + 2 }, targetCast: { x: 158, y: Math.max(42, mbY + m + 27), w: 150 }, threat: { x: 158, y: Math.max(42, mbY + m + 27) + 20 }, partyY: 76 }
    : { targetCast: { x: 4, y: gy, w: frameW }, threat: { x: 4, y: gy + Math.max(20, m + 2) }, buffs: { x: 4, y: gy + Math.max(20, m + 2) + 17 }, partyY: gy + Math.max(20, m + 2) + 17 + 25 };
  return {
    touch: true, minHit: m, W, H, menuTray: tray, groupStack: !side,
    player: { x: 4, y: 4, w: frameW, h: 34 },
    party: (i) => ({ x: 4, y: grp.partyY + i * 22, w: 110, h: 20 }),
    target: { x: 4, y: 40, w: frameW, h: 34 },
    buffs: grp.buffs, targetCast: grp.targetCast, threat: grp.threat,
    zoneLabel: { x: W - 4 - mmW, y: 2, w: mmW, h: 13 },
    minimap: { x: W - 4 - mmW, y: 15, w: mmW, h: mmH },
    tracker: { x: W - 4 - 150, y: trY, w: 150, maxLines: Math.max(2, Math.min(8, Math.floor((clusterTop - 6 - trY - 20) / 11))),
      header: trackerHead },
    bar: [],
    cast: { x: Math.floor((W - 150) / 2), y: Math.min(H - 64, clusterTop - 6), w: 150 },
    xp: { y: H - 10 },
    chat: { x: 4, w: Math.min(170, W - 6 * p - 16), lines: 3, bottom: H - 16, passive: true },
    menuBar: mb, cluster, mapBtns,
    // mounts: the horseshoe (shown once you own one) in the free spot above slot 8, by the bar's left end
    mountBtn: { id: 'mount', x: right - 6 * p, y: bottom - 2 * p, w: p, h: p },
  };
}

/**
 * Quest tracker rows (still 1): a gold "Quests" heading, then each tracked quest (max 5) as an icon line with its
 * name wrapped to the width, the count right-aligned on the first line when the quest has one count objective,
 * and one gray line per extra objective. wrap(text, width) -> lines; textW(text) -> px.
 */
export function trackerRows(quests, width, wrap, textW, { maxQuests = 5, areas = false, compact = false, selected = null } = {}) {
  // compact (the phone, Scott 2026-11-19: "the quest text and box are too big"): a small heading, each quest on one line,
  // the where-to-go line and the next objective only for the selected quest (the one the map and arrow follow)
  if (compact) {
    const rows = [{ kind: 'head', text: 'Quests', h: 12, small: true }];
    const list = (quests || []).slice(0, maxQuests);
    const sel = list.find((q) => q.id === selected) || list[0];
    for (const q of list) {
      const objs = q.objectives || [];
      const count = objs.length === 1 && objs[0].need > 1 ? `${objs[0].cur}/${objs[0].need}` : (q.done ? 'Done' : '');
      const nameW = width - 22 - (count ? textW(count) + 6 : 0);
      const lines = wrap(q.name, nameW);
      rows.push({ kind: 'quest', text: lines.length > 1 ? `${lines[0]}...` : lines[0] || '', right: count, done: !!q.done, id: q.id, h: 11 });
      if (q !== sel) continue;
      const next = objs.length > 1 ? objs.find((o) => o.cur < o.need) : null;
      // questfix: a one-goal quest says its goal here too (it showed only the place); the arrow and the map say where
      const one = !q.done && objs.length === 1 && objs[0].text;
      if (one) { wrap(one, width - 30).slice(0, 2).forEach((ln) => rows.push({ kind: 'obj', text: ln, id: q.id, h: 11 })); if (q.note) rows.push({ kind: 'note', text: q.note, id: q.id, h: 11 }); continue; }
      const where = q.done ? (q.turnInName ? `Return to ${q.turnInName}` : '') : next ? `${next.need > 1 ? `${next.cur}/${next.need} ` : ''}${next.text}` : (areas ? q.areaName || '' : '');
      if (where) { const wl = wrap(where, width - 30); rows.push({ kind: 'area', text: wl.length > 1 ? `${wl[0]}...` : wl[0], id: q.id, h: 11 }); }
    }
    return rows;
  }
  const rows = [{ kind: 'head', text: 'Quests', h: 16 }];
  for (const q of (quests || []).slice(0, maxQuests)) {
    const objs = q.objectives || [];
    const count = objs.length === 1 && objs[0].need > 1 ? `${objs[0].cur}/${objs[0].need}` : (q.done ? 'Done' : '');
    const nameW = width - 22 - (count ? textW(count) + 6 : 0);
    const lines = wrap(q.name, nameW);
    lines.forEach((ln, i) => rows.push({ kind: i === 0 ? 'quest' : 'quest2', text: ln, right: i === 0 ? count : '', done: !!q.done, id: q.id, h: 11 }));
    // where to go (CRITIQUE_1 item 9): the objective's area, or who to hand it to
    const where = areas ? (q.done ? (q.turnInName ? `Return to ${q.turnInName}` : '') : q.areaName || '') : '';
    if (where) for (const ln of wrap(where, width - 30).slice(0, 1)) rows.push({ kind: 'area', text: ln, id: q.id, h: 11 });
    // questfix: a one-goal quest says its goal under the place (the count is on the name's line); a tide quest says when
    if (objs.length === 1 && objs[0].text && !q.done) for (const ln of wrap(objs[0].text, width - 30).slice(0, 2)) rows.push({ kind: 'obj', text: ln, id: q.id, h: 11 });
    if (q.note && !q.done) rows.push({ kind: 'note', text: q.note, id: q.id, h: 11 });
    if (objs.length > 1) {
      for (const o of objs) {
        const t = `${o.need > 1 ? `${o.cur}/${o.need} ` : ''}${o.text}`;
        for (const ln of wrap(t, width - 30)) rows.push({ kind: 'obj', text: ln, done: o.cur >= o.need, id: q.id, h: 11 });
      }
    }
  }
  return rows;
}

/** Centered menu window rects. */
export function menuRect(id) {
  switch (id) {
    case 'talents': return { x: 40, y: 34, w: 560, h: 316 };
    case 'character': return { x: 24, y: 40, w: 250, h: 270 };
    case 'bags': return { x: 400, y: 120, w: 216, h: 190 };
    case 'quests': return { x: 70, y: 30, w: 500, h: 300 };
    case 'map': return { x: 40, y: 24, w: 560, h: 316 };
    case 'menu': return { x: 170, y: 30, w: 300, h: 300 };
    default: return { x: 120, y: 60, w: 400, h: 240 };
  }
}

/**
 * Talent tree node positions (still 3): three branch columns, 5 tiers. Nodes per tier are spread around the column
 * centre at a pitch of max(42, minHit) px; tiers step max(44, minHit) px.
 */
export function talentLayout(panel, branches, nodesByBranchTier, { minHit = 15, sz = 24 } = {}) {
  const colw = Math.floor((panel.w - 24) / 3);
  const step = Math.max(44, minHit), pitch = Math.max(42, minHit, sz + 6);
  const out = [];
  branches.forEach((b, ci) => {
    const cx0 = panel.x + 12 + ci * colw, mid = cx0 + Math.floor(colw / 2);
    const tiers = nodesByBranchTier[b.id] || [];
    const col = { branch: b.id, x: cx0 + 4, y: panel.y + 50, w: colw - 8, h: panel.h - 66, mid, nodes: [] };
    tiers.forEach((ids, ti) => {
      const y = panel.y + 86 + ti * step;
      const n = ids.length;
      ids.forEach((id, ni) => {
        const cx = Math.round(mid + (ni - (n - 1) / 2) * pitch);
        col.nodes.push({ id, tier: ti + 1, x: cx - sz / 2, y, w: sz, h: sz, cx, cy: y + sz / 2,
          hit: { x: cx - Math.max(sz, minHit) / 2, y: y + sz / 2 - Math.max(sz, minHit) / 2, w: Math.max(sz, minHit), h: Math.max(sz, minHit) } });
      });
    });
    out.push(col);
  });
  return out;
}

/**
 * peyfix (player note 2026-12-21, drops you could not see in the bags): the shape of the bags window so that every slot can
 * be reached. Big finger targets made a phone's grid taller than the screen from about 21 slots on, and the last rows (the
 * newest drops) fell off the bottom. It takes up to 8 columns when `wide`, and past that it turns pages.
 *   n slots, minHit, foot (px under the grid), extra (px kept above the window for the quest strip), w (the usual width)
 *   -> { cols, rows, w, h, pages, per (slots a page), btnH (the page button's height, 0 = one page) }
 */
export function bagShape(n, { minHit = 0, foot = 26, extra = 0, wide = false, w = 216 } = {}) {
  const pitch = Math.max(22, minHit), head = 28, room = 320 - head - foot - extra;
  let cols = Math.max(1, Math.min(8, Math.floor((w - 16) / pitch)));
  const fit = Math.max(1, Math.floor(room / pitch));
  if (wide && Math.ceil(n / cols) > fit) { cols = Math.max(cols, Math.min(8, Math.ceil(n / fit))); w = Math.max(w, cols * pitch + 16); }
  let rows = Math.ceil(n / cols), btnH = 0;
  if (rows > fit) { btnH = Math.max(18, minHit); rows = Math.max(1, Math.floor((room - btnH - 2) / pitch)); }
  const per = btnH ? rows * cols : n;
  return { cols, rows, w, h: head + rows * pitch + (btnH ? btnH + 2 : 0) + foot, pages: Math.max(1, Math.ceil(n / per)), per, btnH };
}

/** Bag grid: `n` slots, `cols` per row, pitch max(22, minHit). */
export function bagGrid(rect, n, { minHit = 15 } = {}) {
  const pitch = Math.max(22, minHit);
  const cols = Math.max(1, Math.min(8, Math.floor((rect.w - 16) / pitch)));
  const gx = rect.x + Math.floor((rect.w - cols * pitch) / 2), gy = rect.y + 28;
  return Array.from({ length: n }, (_, i) => ({ i, x: gx + (i % cols) * pitch, y: gy + Math.floor(i / cols) * pitch, w: pitch - 2, h: pitch - 2 }));
}

/**
 * hudfix2 (backlog 26): where a world label box (a door's "<name>" over "Cave, levels 1 to 6") goes on a HUD layer of
 * width W: centred over its anchor hx, ending above hy, but kept whole on the layer (a door near a phone's right edge
 * had its label cut off) and below `top` (a phone's top buttons). Returns { x, y, cx } (cx: the centre for the text).
 */
export function labelSpot(hx, hy, bw, bh, W, top = 2) {
  const x = Math.max(2, Math.min(Math.round(hx - bw / 2), W - bw - 2));
  return { x, y: Math.max(top, hy - bh), cx: x + bw / 2 };
}

export const inRect =(r, x, y) => !!r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
