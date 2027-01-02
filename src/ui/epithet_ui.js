// Epithets in the talents window (?calling=1; src/data/callings.js, the HUD's builds2.calling from src/sim/builds2.js
// callingView). The Epithet view takes the place of the six track columns (the report: a tab, never a squeezed seventh
// column): the class's two Epithets side by side, each its six nodes in four tiers, its name, and its line. The chosen one
// is lit and its nodes are learned like track nodes (b2_learn); the other is shown dim to compare, and is changed at the
// trainer. Pure layout (node tests) plus the drawing talents2.js calls.
import { CALLING_WORDS, callingById, callingOfNode } from '../data/callings.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const rankText = (text, r) => text.replace(/\{r\*([\d.]+)\}/g, (_, k) => String(Math.round(r * Number(k) * 100) / 100));
const fill = (t, o) => Object.entries(o).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), t);
const TIER_STEP = 2;

/**
 * The Epithet view's boxes inside `area` (the columns' place): one panel per Epithet of the class, side by side, each with
 * its nodes in four tier rows (two, two, one, one). `hit` is the touch target (HUD px), `sz` the node icon.
 */
export function epithetLayout(area, cls, { touch = false, hit = 15, sz = 24, options = null } = {}) {
  const ids = options || [];
  const n = Math.max(1, ids.length);
  const gapX = 6;
  const step = Math.max(touch ? hit : 37, sz + 10);
  const nodeHit = touch ? hit : sz + 4;
  // side by side while two full targets fit in a panel; else one above the other (an upright phone), and the body scrolls
  const stack = n > 1 && Math.floor((area.w - gapX * (n - 1)) / n) < 2 * nodeHit + 16;
  const pw = stack ? area.w : Math.floor((area.w - gapX * (n - 1)) / n);
  const ph = 34 + 3 * step + sz + 14 + 3 * 11 + 6;   // title, status, four tiers, the line
  const h = stack ? ph : Math.max(area.h, ph);
  const panels = ids.map((id, i) => {
    const c = callingById(id);
    const x = stack ? area.x : area.x + i * (pw + gapX), y = stack ? area.y + i * (ph + gapX) : area.y, mid = x + Math.floor(pw / 2);
    const rowY = [0, step, 2 * step, 3 * step].map((d) => y + 34 + d), lineY = rowY[3] + sz + 14;
    const nodes = [];
    for (let tier = 1; tier <= 4; tier++) {
      const list = c ? c.nodes.filter((o) => o.tier === tier) : [];
      const gap = list.length > 1 ? Math.max(sz + 18, nodeHit + 6) : 0;   // two full targets side by side, never touching
      list.forEach((o, k) => {
        const nx = Math.round(mid + (k - (list.length - 1) / 2) * gap - sz / 2), ny = rowY[tier - 1];
        const cx = nx + sz / 2, cy = ny + sz / 2;
        nodes.push({ id: o.id, tier, x: nx, y: ny, w: sz, h: sz, hit: { x: Math.round(cx - nodeHit / 2), y: Math.round(cy - nodeHit / 2), w: nodeHit, h: nodeHit } });
      });
    }
    return { id, x, y, w: pw, h, mid, nodes, lineY };
  });
  return { panels, sz, stack, h: stack ? n * (ph + gapX) - gapX : h };
}

/** The tooltip (desktop) or card (phone) for Epithet node `id`. `can`: it can be learned now. */
export function epNodeTip(V, id, { touch = false } = {}) {
  const c = callingOfNode(id);
  const o = c ? c.nodes.find((x) => x.id === id) : null;
  if (!o) return { title: id, body: '', foot: '', can: false };
  const mine = V.chosen === c.id;
  const r = mine ? (V.ranks[id] || 0) : 0;
  let body = rankText(o.text, Math.max(1, r));
  if (r > 0 && r < o.maxRanks) body += ` Next rank: ${rankText(o.text, r + 1)}`;
  const lines = [];
  if (o.capstone) lines.push(`${CALLING_WORDS.capstone}.`);
  if (o.tier > 1 && !mine) lines.push(fill(CALLING_WORDS.needs, { n: (o.tier - 1) * TIER_STEP }));   // yours: the foot says it, only while unmet
  const why = V.why ? V.why[id] : 'calling';
  let foot, can = false;
  if (!V.open) foot = fill(CALLING_WORDS.opensAt, { n: V.level });
  else if (!V.chosen) foot = CALLING_WORDS.choose;
  else if (!mine) foot = CALLING_WORDS.otherFoot;
  else if (!why) { foot = touch ? CALLING_WORDS.learnFootTouch : CALLING_WORDS.learnFoot; can = true; }
  else if (why === 'max') foot = 'Already at full rank.';
  else if (why === 'tier') foot = fill(CALLING_WORDS.needs, { n: (o.tier - 1) * TIER_STEP });
  else if (why === 'points') foot = 'No talent points left.';
  else foot = CALLING_WORDS.fail[why] || CALLING_WORDS.fail.unknown;
  return { title: o.name, right: `Rank ${r}/${o.maxRanks}`, sub: fill(CALLING_WORDS.tierSub, { name: cap(c.name), n: o.tier }), body: cap(body), lines, foot, footColor: can || why === 'max' ? 'green' : 'red', can };
}

/**
 * Draw the Epithet view. Returns { hovered, nodeAt } for talents2.js's tooltip and phone card. A node of the chosen
 * Epithet learns on a click (desktop) or opens the card (phone, `ep:<id>` in st.talentSel).
 */
export function drawEpithet(ctx, g, ep, V, st, regions, act, { touch = false, hov = null, sel = null, star = null, inRect }) {
  let hovered = null;
  const nodeAt = {};
  for (const P of ep.panels) {
    const c = callingById(P.id);
    if (!c) continue;
    const mine = V.chosen === c.id, dim = !mine;
    g.window(ctx, P.x, P.y, P.w, P.h, 'thin', mine ? 'ember' : 'blue', 0.55);
    g.text(ctx, g.clip(cap(c.name), P.w - 8, true), P.mid, P.y + 3, mine ? 'gold' : 'cream', { large: true, align: 'center' });
    const status = !V.open ? fill(CALLING_WORDS.opensAt, { n: V.level }) : mine ? fill(CALLING_WORDS.points, { spent: V.spent, cap: V.cap }) : V.chosen ? CALLING_WORDS.notYours : CALLING_WORDS.choose;
    g.text(ctx, g.clip(status, P.w - 8), P.mid, P.y + 19, mine ? 'green' : 'gray', { align: 'center' });
    // tier lines: lit once the tier above is open
    const spent = mine ? V.spent : 0;
    for (let t = 1; t < 4; t++) {
      const a = P.nodes.filter((n) => n.tier === t), b = P.nodes.filter((n) => n.tier === t + 1);
      if (!a.length || !b.length) continue;
      const y0 = a[0].y + ep.sz + 10, y1 = b[0].y - 2, lit = spent >= t * TIER_STEP;
      const xs = [...a, ...b].map((n) => n.x + ep.sz / 2), busY = Math.round((y0 + y1) / 2);
      for (const [color, w] of [['#14101e', 3], [lit ? '#f9d77a' : '#3a3f6b', 1]]) {
        if (a.length === 1 && b.length === 1) g.line(ctx, P.mid, y0, P.mid, y1, color, w);
        else {
          g.line(ctx, Math.min(...xs), busY, Math.max(...xs), busY, color, w);
          for (const n of a) g.line(ctx, n.x + ep.sz / 2, y0, n.x + ep.sz / 2, busY, color, w);
          for (const n of b) g.line(ctx, n.x + ep.sz / 2, busY, n.x + ep.sz / 2, y1, color, w);
        }
      }
    }
    for (const n of P.nodes) {
      const o = c.nodes.find((x) => x.id === n.id);
      const r = mine ? (V.ranks[o.id] || 0) : 0;
      const why = mine ? V.why[o.id] : 'calling';
      const state = r > 0 ? 'taken' : !why ? 'available' : 'locked';
      g.window(ctx, n.x, n.y, ep.sz, ep.sz, 'thin', state === 'taken' ? 'ember' : state === 'available' ? 'blue' : 'slate', 1);
      g.iconIn(ctx, o.icon, n.x, n.y, ep.sz, ep.sz, state === 'locked' ? (dim ? 0.35 : 0.45) : 1);
      if (state === 'locked') g.scrim(ctx, n.x + 2, n.y + 2, ep.sz - 4, ep.sz - 4, 90);
      if (o.capstone) { g.outline(ctx, n.x - 2, n.y - 2, n.x + ep.sz + 1, n.y + ep.sz + 1, '#b8862b'); g.outline(ctx, n.x - 3, n.y - 3, n.x + ep.sz + 2, n.y + ep.sz + 2, '#14101e'); }
      if (state === 'taken') g.outline(ctx, n.x - 1, n.y - 1, n.x + ep.sz, n.y + ep.sz, '#f9d77a');
      else if (state === 'available') g.outline(ctx, n.x - 1, n.y - 1, n.x + ep.sz, n.y + ep.sz, '#b6cc58');
      if (star === o.id) g.icon(ctx, 'icon_star', n.x + ep.sz + 3, n.y + 6);
      g.text(ctx, `${r}/${o.maxRanks}`, n.x + ep.sz / 2 + 1, n.y + ep.sz + 1, r > 0 ? 'gold' : !why ? 'green' : 'dim', { align: 'center' });
      const key = `ep:${o.id}`;
      const isHov = hov && inRect(n.hit, hov.x, hov.y);
      if (isHov || sel === key) { g.outline(ctx, n.x - 2, n.y - 2, n.x + ep.sz + 1, n.y + ep.sz + 1, '#fff7d6'); if (isHov) hovered = { kind: 'epnode', id: o.id, n }; }
      nodeAt[key] = { n, P };
      regions.push({ rect: n.hit, kind: 'talent', id: key, label: `b2ep:${o.id}`,
        on: () => {
          if (touch) { st.talentSel = st.talentSel === key ? null : key; return; }
          const tip = epNodeTip(V, o.id);
          if (tip.can) act.b2({ t: 'b2_learn', node: o.id }); else act.toast(tip.foot);
        } });
    }
    const lines = g.wrap(c.line, P.w - 14).slice(0, 3);
    lines.forEach((ln, i) => g.text(ctx, ln, P.mid, P.lineY + i * 11, dim ? 'gray' : 'cream', { align: 'center' }));
  }
  return { hovered, nodeAt };
}
