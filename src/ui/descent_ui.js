// The Long Descent, the cards (BACKLOG 219, slices 1 and 2; D:/LQOnline/descent/BRIEF.md). Drawn with the g.* calls so the skin
// and Text size apply. Reads the HUD block's `descent` part (src/sim/descent.js hudOf) and the run flow's state
// (src/descent/flow.js, through hooks main.js passes with ui.setDescent). Hidden unless the flag is on (?descent=1).
//
//   const DU = createDescentUI({ g, send, toast })
//   DU.setHooks(h)                    h = { on(), door, state(), go({ carry }), carryOn(), stop(), walkOut(), card(), clearCard(), active() }
//   DU.draw(ctx, L, regions, hud, me, busy)   the door button and card; in a run the floor chip, the nearest chest's card,
//                                     the landing card; the end card. Returns true when a card wants the phone screen.
//   DU.onEvent(ev, me)                short toasts (a new floor, a find, the stair shut)
//   nearDoor(door, me, tiles)         pure (node tests)
//   deepPieces(hud)                   pure: the real hero's Deepfound pieces (worn and in the bag) the door card offers to carry
//
// Slice 2: the door card lets the hero pick up to 2 Deepfound pieces to carry in (one big toggle row each); a chest may
// hold a keepsake (its name and rule in large text); the floor 5 landing has a Go down button; the end card lists what
// the run gave the real hero (Deepfound pieces, the depth mark).
//
// Phones: a chest is chosen by walking up to it. Only the nearest chest shows its card, in large text, with one button.
//
// descentfix1 (where the cards go): a card that is not modal (the chest and keepsake cards, the floor chip and Walk out, the
// door button) never covers a live HUD control or frame. It takes the spot clearSpot() finds among this frame's own HUD
// regions (hudClear(): the boxes of src/ui/layout.js or the Grand tome's src/ui/tome/layout.js, as the HUD drew them, so a
// moved or resized piece counts where it is), narrowing as far as its text allows. The door, landing and end cards are
// modal on a phone: a press anywhere off them is taken by a blocker under them (nothing behind them can be pressed, and the
// thumb stick does not start), so they may sit over the thumb buttons. On a PC they take a clear spot too, and turn modal
// only on a window too small to hold them clear.
// SCOTT: EVERY WORD IN DESCENT_WORDS IS A DRAFT (descent lane, 2026-12-23).
import { RARITY_COLOR, RARITY_NAME } from './gamedata.js';

export const DESCENT_WORDS = {
  button: 'The Long Descent', title: 'The Long Descent',
  intro: 'One long cave, with new floors every time you go in. You start with nothing and see how deep you get.',
  start: (cls) => `You go down as a level 1 ${cls} with your starting gear and two skills.`,
  safe: 'Your hero waits here, safe and unchanged, until you come back up.',
  stopped: (n) => `Your descent waits at the floor ${n} landing.`,
  best: (n) => `Your best: floor ${n}.`,
  markLine: (n) => `Your depth mark: floor ${n}.`,
  carryHead: (n) => `Deepfound pieces you can carry in (up to ${n}). They start at your run level and grow with you.`,
  carryOn1: 'Carry in', carryOff: 'Leave here',
  carried: (n) => `You carry in ${n} Deepfound piece${n === 1 ? '' : 's'}.`,
  go: 'Go down', carryOn: 'Carry on', newRun: 'New run', close: 'Close',
  solo: 'For one hero for now. Friends come next.',
  combat: 'Not while you are fighting.',
  chip: (f, k) => `The Long Descent, floor ${f}${k ? `, ${k} keepsake${k === 1 ? '' : 's'}` : ''}`,
  walkOut: 'Walk out', walkSure: 'End the run?',
  chestHead: 'Three chests. Take one; the other two shut.',
  keepsake: 'Keepsake, for this run only',
  keepFound: (name) => `Keepsake: ${name}.`,
  take: 'Take this one', taken: 'You took this one.',
  slot: (s) => SLOT_WORDS[s] || 'Gear',
  ilvl: (n) => `item level ${n}`,
  landing: 'The Landing',
  landingLine: 'You are safe here. Stop for now and carry on later, or walk out and end the run.',
  landingOn: 'You are safe here. Take the stair down when you are ready, stop for now and carry on later, or walk out.',
  onward: 'The stair leads down to the Bone Floors.',
  notYet: 'The way down from here opens in a later update.',
  stop: 'Stop for now', down: 'Go down',
  endTitle: (reason) => (reason === 'fell' ? 'You fell' : 'You walked out'),
  deepest: (n) => `Deepest floor: ${n}`,
  bestLine: (n, isNew) => (isNew ? `Your best: floor ${n}. A new best!` : `Your best: floor ${n}`),
  cls: (c) => `Class: ${c}`,
  deepGot: (name, f) => `Deepfound: ${name} (floor ${f}). It waits for your hero.`,
  markGot: (f) => `Depth mark: floor ${f}, and its title.`,
  keepsCount: (n) => `Keepsakes found: ${n}.`,
  back: 'Back to the door',
  floor: (f, lvl) => `Floor ${f}. You are level ${lvl}.`,
  found: (name) => `You took ${name}.`,
  shut: 'The way down is shut for now.',
  bossDown: 'The way down is open.',
  landed: 'The landing. Safe for now.',
};
const W = DESCENT_WORDS;
const SLOT_WORDS = { main: 'Main hand', off: 'Off hand', two: 'Two hands', head: 'Head', chest: 'Chest armor', legs: 'Legs', feet: 'Feet', hands: 'Hands',
  shoulders: 'Shoulders', waist: 'Waist', wrist: 'Wrists', back: 'Back', neck: 'Neck', finger: 'Ring', trinket: 'Trinket' };
const CLS = { warden: 'Warden', mender: 'Mender', scribe: 'Scribe', wayfinder: 'Wayfinder', inkblade: 'Inkblade' };

const KEEP_COLOR = '#c9a0ff';
/** The real hero's Deepfound pieces from its HUD (worn first, then the bag): [{ ref: { slot } | { uid }, name, rarity }]. */
export function deepPieces(hud) {
  const out = [];
  if (!hud) return out;
  for (const [slot, v] of Object.entries(hud.equip || {})) if (v && v.deep && !v.deep.carried) out.push({ ref: { slot }, key: `s:${slot}`, name: v.name, rarity: v.rarity, worn: true });
  for (const v of (hud.bag && hud.bag.items) || []) if (v && v.deep && !v.deep.carried && v.uid != null) out.push({ ref: { uid: v.uid }, key: `u:${v.uid}`, name: v.name, rarity: v.rarity, worn: false });
  return out;
}

/** Is the hero (a snapshot entity, pixels) within `tiles` of the door spot (tiles)? */
export function nearDoor(door, me, tiles = 2) {
  if (!door || !me || me.zone !== door.zone) return false;
  const tx = Math.floor(me.x / 16), ty = Math.floor((me.y - 1) / 16);
  return Math.max(Math.abs(tx - door.x), Math.abs(ty - door.y)) <= tiles;
}

const hitR = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const areaR = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
// region kinds that are HUD furniture a card may cover if it must (as little as can be): buffs, the XP bar, the chat log, quest rows
const SOFT_KINDS = new Set(['aura', 'xp', 'chat', 'tracker_quest']);
// frames (no press does anything there): a card may sit over one only when no clear spot is left (a phone held upright
// with a target up); controls never
const FRAME_KINDS = new Set(['player', 'target', 'party', 'minimap', 'orb']);
const SKIP_KINDS = new Set(['scroll', 'mark', 'place', 'skin']);

/** descentfix1 (pure): this frame's HUD regions (from where the HUD began, ui.js st.hudFrom) as what a card keeps clear of:
 *  { ctl: controls, frames, soft }. A layer-sized region (a blocker) and an unnamed window are not HUD pieces. */
export function hudClear(regs, L) {
  const out = { ctl: [], frames: [], soft: [] };
  for (const r of regs || []) {
    const b = r && r.rect;
    if (!b || !(b.w > 0) || !(b.h > 0) || SKIP_KINDS.has(r.kind) || (r.kind === 'window' && !r.id)) continue;
    if (L && b.w >= L.W - 1 && b.h >= L.H - 1) continue;
    if (String(r.label || '').startsWith('descent:') || String(r.id || '').startsWith('descent')) continue;
    (SOFT_KINDS.has(r.kind) ? out.soft : FRAME_KINDS.has(r.kind) ? out.frames : out.ctl).push({ x: b.x, y: b.y, w: b.w, h: b.h });
  }
  // a phone's chat log is passive (no region): its box from the layout, as soft
  const t = L && L.tome, cl = t && t.d && t.d.chatLog;
  if (L && L.touch && L.chat && L.chat.passive) {
    if (cl) out.soft.push({ x: cl.x * t.k, y: cl.y * t.k, w: cl.w * t.k, h: cl.h * t.k });
    else if (!t) out.soft.push({ x: L.chat.x, y: L.chat.bottom - (L.chat.lines || 3) * 11, w: L.chat.w, h: (L.chat.lines || 3) * 11 });
  }
  return out;
}

/** descentfix1 (pure): where a card goes. Widths from w0 down to wMin (8 px steps); the first width with a spot inside
 *  `bounds` over none of `hard` wins, and of its spots the one over the least of `soft` (px), then the nearest to
 *  pref(w, h) (where it sits on an empty screen). hOf(w) is its height at width w (its text wraps). Every spot that can be
 *  clear is tried: one slid left and up until it meets a box or the edge is among them. null when no width fits. */
export function clearSpot({ hard = [], soft = [], bounds, w0, wMin = w0, hOf, pref }) {
  const out = (r) => { const x = Math.floor(r.x), y = Math.floor(r.y); return { x, y, w: Math.ceil(r.x + r.w) - x, h: Math.ceil(r.y + r.h) - y }; };
  hard = hard.map(out);
  bounds = { x: Math.ceil(bounds.x), y: Math.ceil(bounds.y), w: Math.floor(bounds.x + bounds.w) - Math.ceil(bounds.x), h: Math.floor(bounds.y + bounds.h) - Math.ceil(bounds.y) };
  for (let w = Math.floor(w0); w >= wMin; w -= 8) {
    const h = Math.ceil(hOf(w));
    if (h > bounds.h || w > bounds.w) continue;
    const p0 = pref(w, h), p = { x: Math.round(p0.x), y: Math.round(p0.y) };
    const xs = new Set([p.x, bounds.x, bounds.x + bounds.w - w]), ys = new Set([p.y, bounds.y, bounds.y + bounds.h - h]);
    for (const r of hard) { xs.add(r.x + r.w); xs.add(r.x - w); ys.add(r.y + r.h); ys.add(r.y - h); }
    let best = null;
    for (const x of xs) {
      if (x < bounds.x || x + w > bounds.x + bounds.w) continue;
      for (const y of ys) {
        if (y < bounds.y || y + h > bounds.y + bounds.h) continue;
        const c = { x, y, w, h };
        if (hard.some((r) => hitR(c, r))) continue;
        const sa = soft.reduce((n, r) => n + areaR(c, r), 0), d = Math.abs(x - p.x) + Math.abs(y - p.y);
        if (!best || sa < best.sa || (sa === best.sa && d < best.d)) best = { x, y, w, h, sa, d };
      }
    }
    if (best) return { x: best.x, y: best.y, w, h };
  }
  return null;
}

export function createDescentUI({ g, send, toast }) {
  const S = { open: false, sure: false, sureAt: 0, carry: [], card: null, modal: false };
  let H = null;
  const memo = new Map();          // placements, by what was on screen and what the card holds (a frame repeats the last one)
  const bh = (L) => Math.max(g.ls(15), L.touch ? L.minHit || 0 : 0);
  const btn = (ctx, regions, x, y, w, h, label, scheme, on) => {
    g.window(ctx, x, y, w, h, 'thin', scheme, 0.95);
    g.text(ctx, g.clip(label, w - 6), x + w / 2, y + Math.round((h - g.lh) / 2) + 1, on ? 'cream' : 'dim', { align: 'center' });
    if (on) regions.push({ rect: { x, y, w, h }, kind: 'button', label: `descent:${label}`, on });
  };
  const lhOf = (large) => (large ? Math.max(16, g.lh) : g.lh);   // the large font's line is 16 HUD px (gfx.js)
  const lines = (ctx, list, x, y, color, inner, opts) => { const lh = lhOf(!!(opts && opts.large)); let cy = y; for (const s of list) for (const l of g.wrap(s, inner, !!(opts && opts.large))) { g.text(ctx, l, x, cy, color, opts); cy += lh; } return cy; };
  const countLines = (list, inner, large) => list.reduce((n, s) => n + g.wrap(s, inner, large).length, 0);
  const boundsOf = (L) => ({ x: 2, y: 2, w: L.W - 4, h: L.H - 4 });
  /** descentfix1: clearSpot, remembered while the same things are on screen (a placement is the same frame after frame). */
  function place(key, L, avoid, o) {
    const rk = (list) => list.map((r) => `${r.x | 0},${r.y | 0},${Math.ceil(r.w)},${Math.ceil(r.h)}`).join(';');
    const k = `${key}|${L.W}x${L.H}|${g.big ? 1 : 0}|${rk(avoid.ctl)}|${rk(avoid.frames)}|${rk(avoid.soft)}|${rk(o.also || [])}`;
    if (memo.has(k)) return memo.get(k);
    const bounds = boundsOf(L);
    // 1. clear of every control and frame; 2. (a card that must show) clear of the controls, over as little frame as can be
    let r = o.overOnly ? null : clearSpot({ ...o, bounds, hard: [...avoid.ctl, ...avoid.frames, ...(o.also || [])], soft: avoid.soft });
    if (!r && o.overFrames) r = clearSpot({ ...o, bounds, hard: [...avoid.ctl, ...(o.also || [])], soft: [...avoid.frames.flatMap((f) => [f, f, f, f]), ...avoid.soft] });
    if (memo.size > 24) memo.clear();
    memo.set(k, r);
    return r;
  }
  /** A modal card on a phone: everything under it is taken by a blocker, so nothing behind it can be pressed. */
  function blocker(ctx, L, regions) {
    regions.push({ rect: { x: 0, y: 0, w: L.W, h: L.H }, kind: 'window', id: 'descent_modal' });
    g.scrim(ctx, 0, 0, L.W, L.H, 70);
    S.modal = true;
  }

  // descentfix2: a card's buttons in rows, as many to a row as there is room for each whole label (the landing card's
  // "Stop for now" was cut to "Stop for.." on a phone held upright): one row when they fit, else fewer to a row
  const BTN_GAP = 6;
  const btnW = (Wd, n) => Math.floor((Wd - 16 - BTN_GAP * (n - 1)) / n);
  function btnRows(Wd, buttons) {
    const n = buttons.length;
    let per = n;
    while (per > 1 && buttons.some((b) => g.textW(b.label) > btnW(Wd, per) - 6)) per--;
    const out = [];
    for (let i = 0; i < n; i += per) out.push(buttons.slice(i, i + per));
    return out;
  }
  // A card's body at width Wd: its height and its drawing (x, y the top left)
  function cardBody(L, Wd, { title, body, foot = [], buttons, scheme = 'ember', large = false, rows = [] }) {
    const h = bh(L), inner = Wd - 16;
    const bRows = btnRows(Wd, buttons);
    const H0 = 6 + lhOf(true) + 6 + countLines(body, inner, large) * lhOf(large) + (foot.length ? 6 + countLines(foot, inner) * g.lh : 0)
      + (rows.length ? 6 + rows.length * (h + 4) : 0) + 10 + h + (bRows.length - 1) * (h + 4) + 8;
    const draw = (ctx, regions, x, y) => {
      regions.push({ rect: { x, y, w: Wd, h: H0 }, kind: 'window', id: 'descent' });
      g.window(ctx, x, y, Wd, H0, 'std', scheme, 0.96);
      let cy = y + 6;
      g.text(ctx, title, x + 8, cy, 'gold', { large: true }); cy += lhOf(true) + 6;
      cy = lines(ctx, body, x + 8, cy, 'cream', inner, large ? { large: true } : undefined);
      if (foot.length) { cy += 6; cy = lines(ctx, foot, x + 8, cy, 'gray', inner); }
      // toggle rows (the door card's Deepfound pieces): the name in its colour, and a big Carry in / Leave here button
      if (rows.length) cy += 6;
      for (const r of rows) {
        const bw = Math.max(76, g.textW(W.carryOff) + 16);
        g.scrim(ctx, x + 8, cy, Wd - 16, h, r.picked ? 170 : 110);
        g.text(ctx, g.clip(r.label, Wd - 32 - bw), x + 12, cy + Math.round((h - g.lh) / 2) + 1, r.color || 'cream');
        btn(ctx, regions, x + Wd - 8 - bw, cy, bw, h, r.picked ? W.carryOff : W.carryOn1, r.picked ? 'ember' : 'slate', r.on);
        cy += h + 4;
      }
      cy += 10;
      // every row on the first row's grid; a short last row sits to the right (under the last column), clear of the
      // card's lower left corner, where a phone's menu button is drawn over a centred card
      const per = bRows[0].length, bw = btnW(Wd, per);
      for (const row of bRows) {
        const off = (per - row.length) * (bw + BTN_GAP);
        row.forEach((b, i) => btn(ctx, regions, x + 8 + off + i * (bw + BTN_GAP), cy, bw, h, b.label, b.scheme || 'slate', b.on));
        cy += h + 4;
      }
    };
    return { H0, draw };
  }
  /** The door, landing and end cards: centred and modal on a phone; on a PC at a clear spot (modal only when none is left). */
  function card(ctx, L, regions, avoid, key, spec) {
    const touch = !!L.touch;
    const Wd = touch ? Math.min(L.W - 16, 400) : g.big ? 340 : 290;
    const b0 = cardBody(L, Wd, spec);
    const x0 = Math.round((L.W - Wd) / 2);
    const y0 = touch ? Math.max(2, Math.round((L.H - b0.H0) / 2)) : Math.max(30, Math.round((L.H - b0.H0) / 2) - 10);
    const spot = touch ? null : place(key, L, avoid, { w0: Wd, wMin: Math.min(Wd, 240), hOf: (w) => cardBody(L, w, spec).H0, pref: () => ({ x: x0, y: y0 }) });
    if (!spot) { blocker(ctx, L, regions); b0.draw(ctx, regions, x0, y0); return true; }
    const b = spot.w === Wd ? b0 : cardBody(L, spot.w, spec);
    b.draw(ctx, regions, spot.x, spot.y);
    return true;
  }

  function doorButton(ctx, L, regions, avoid) {
    const h = bh(L), w = Math.max(130, g.textW(W.button) + 24);
    // desktop: under the hero, above the tips box; phone: above the hero, clear of the thumb buttons (and of every HUD piece)
    const pref = { x: Math.round((L.W - w) / 2), y: Math.round(L.H * (L.touch ? 0.24 : 0.6)) };
    const r = place('doorbtn', L, avoid, { w0: w, hOf: () => h, pref: () => pref, overFrames: true }) || { ...pref };
    btn(ctx, regions, r.x, r.y, w, h, W.button, 'ember', () => { S.open = true; });
  }
  function doorCard(ctx, L, regions, me, hud, avoid) {
    const st = (H.state && H.state()) || {};
    const cls = CLS[me.cls] || me.cls;
    const body = [W.intro, W.start(cls), W.safe];
    const foot = [];
    if (st.stopped) body.push(W.stopped(st.stopped.landing));
    if (st.best && st.best.floor) foot.push(W.best(st.best.floor));
    if (st.mark >= 10) foot.push(W.markLine(st.mark));
    foot.push(W.solo);
    const ok = !me.inCombat && !me.dead;
    if (!ok) foot.push(W.combat);
    // up to 2 Deepfound pieces to carry in (a new run only: a stopped run keeps what it carried)
    const max = st.carryMax || 2;
    const pieces = st.stopped ? [] : deepPieces(hud);
    S.carry = S.carry.filter((k) => pieces.some((p) => p.key === k));
    if (pieces.length) body.push(W.carryHead(max));
    const rows = pieces.slice(0, 6).map((p) => {
      const picked = S.carry.includes(p.key);
      return { label: p.name, color: RARITY_COLOR[p.rarity] || 'cream', picked,
        on: picked ? () => { S.carry = S.carry.filter((k) => k !== p.key); } : S.carry.length < max ? () => { S.carry = [...S.carry, p.key]; } : null };
    });
    const refs = () => pieces.filter((p) => S.carry.includes(p.key)).map((p) => p.ref);
    const close = { label: W.close, on: () => { S.open = false; } };
    const buttons = st.stopped
      ? [{ label: W.carryOn, scheme: 'ember', on: ok ? () => { S.open = false; H.carryOn(); } : null }, { label: W.newRun, on: ok ? () => { S.open = false; H.go({ carry: [] }); } : null }, close]
      : [{ label: W.go, scheme: 'ember', on: ok ? () => { S.open = false; const c = refs(); S.carry = []; H.go({ carry: c }); } : null }, close];
    const key = `door|${body.join('/')}|${foot.join('/')}|${rows.map((r) => `${r.label}${r.picked ? 1 : 0}`).join('/')}|${buttons.length}`;
    return card(ctx, L, regions, avoid, key, { title: W.title, body, foot, buttons, rows });
  }

  /** The floor chip and Walk out: under your frame, or (with a chest card up) wherever is clear. Returns the rects it took. */
  function chip(ctx, L, regions, ds, me, nowS, avoid, also) {
    const t = W.chip(ds.floor, (ds.keeps || []).length);
    const pf = L.player || { x: 4, y: 4, w: 150, h: 34 };
    const tw = g.textW(t, false) + 8, th = g.lh + 2;
    const walk = !(ds.landing || me.dead);
    // Walk out: a second press within 4 s ends the run (no window in a fight)
    if (S.sure && nowS - S.sureAt > 4) S.sure = false;
    const h = bh(L), label = S.sure ? W.walkSure : W.walkOut, w = Math.max(70, g.textW(label) + 16);
    const bw = Math.max(tw, walk ? w : 0), bhh = th + (walk ? 2 + h : 0);
    const pref = { x: L.touch ? pf.x : pf.x + pf.w + 6, y: L.touch ? pf.y + pf.h + 2 + 2 * (g.lh + 3) : pf.y + 2 + 2 * (g.lh + 3) };
    const r = place(`chip|${bw}x${bhh}`, L, avoid, { w0: bw, hOf: () => bhh, pref: () => pref, also, overFrames: true });
    if (!r) return [];                       // no room left beside a chest card: the chip waits until the hero steps off the chest
    g.scrim(ctx, r.x, r.y, tw, th, 150);
    g.text(ctx, t, r.x + 4, r.y + 1, 'gold', { small: true });
    const took = [{ x: r.x, y: r.y, w: tw, h: th }];
    if (!walk) return took;
    btn(ctx, regions, r.x, r.y + th + 2, w, h, label, S.sure ? 'ember' : 'slate', () => { if (S.sure) { S.sure = false; H.walkOut(); } else { S.sure = true; S.sureAt = nowS; } });
    took.push({ x: r.x, y: r.y + th + 2, w, h });
    return took;
  }
  // The chest card's body at width Wd (a gear find or a keepsake): its height and its drawing. tight 1: the name in the
  // body font (a small phone screen); tight 2: and no "Three chests" line (the button still says Take this one)
  function chestBody(L, Wd, c, tight = 0) {
    const f = c.find, h = bh(L), inner = Wd - 16;
    const keep = f.kind === 'keep';
    const rar = (f.inst && f.inst.rarity) || 'common';
    const big = tight < 1, nlh = big ? lhOf(true) : g.lh;
    const head = tight >= 2 ? [] : g.wrap(c.choosing ? W.chestHead : W.taken, inner);
    const nameLines = g.wrap(keep ? f.name : f.name || f.item, inner, big);
    const sub = keep ? [W.keepsake] : g.wrap(`${RARITY_NAME[rar] || rar} ${W.slot(f.slot).toLowerCase()}, ${W.ilvl((f.inst && f.inst.ilvl) || 1)}`, inner);
    const textLines = keep ? g.wrap(f.text || '', inner) : [];
    const H0 = 6 + head.length * g.lh + (head.length ? 4 : 0) + nameLines.length * nlh + 4 + sub.length * g.lh + (keep ? 2 + textLines.length * g.lh : 0) + 8 + (c.choosing ? h + 8 : 0);
    const draw = (ctx, regions, x, y) => {
      regions.push({ rect: { x, y, w: Wd, h: H0 }, kind: 'window', id: 'descent_chest' });
      g.window(ctx, x, y, Wd, H0, 'std', keep ? 'violet' : 'ember', 0.96);
      let cy = y + 6;
      for (const l of head) { g.text(ctx, l, x + 8, cy, 'gray'); cy += g.lh; }
      if (head.length) cy += 4;
      for (const l of nameLines) { g.text(ctx, l, x + 8, cy, keep ? KEEP_COLOR : RARITY_COLOR[rar] || 'white', big ? { large: true } : undefined); cy += nlh; }
      cy += 4;
      for (const l of sub) { g.text(ctx, l, x + 8, cy, keep ? 'gold' : 'cream'); cy += g.lh; }
      if (keep) { cy += 2; for (const l of textLines) { g.text(ctx, l, x + 8, cy, 'cream'); cy += g.lh; } }
      cy += 8;
      const tw = Math.min(160, Wd - 16);
      if (c.choosing) btn(ctx, regions, x + Math.round((Wd - tw) / 2), cy, tw, h, W.take, 'ember', () => send({ t: 'interact', id: c.id }));
    };
    return { H0, draw };
  }
  /** The nearest chest's card (gear or keepsake): never over a HUD control or frame; it narrows to fit a phone's free room. */
  function chestCard(ctx, L, regions, c, avoid) {
    if (!c.find) return null;
    const touch = !!L.touch;
    const w0 = touch ? Math.min(L.W - 16, 420) : g.big ? 320 : 280;
    const wMin = Math.min(w0, Math.max(96, g.textW(W.take) + 24));
    const prefY = Math.round(L.H * (touch ? 0.16 : 0.13));   // above the hero, below the target frame: the chests stay in view
    const key = `chest|${c.id}|${c.choosing ? 1 : 0}|${c.find.kind}|${c.find.name || c.find.item}`;
    const o = (tight, over, wMin) => ({ w0, wMin, hOf: (w) => chestBody(L, w, c, tight).H0, pref: (w) => ({ x: (L.W - w) / 2, y: prefY }), overFrames: over, overOnly: over, tight });
    // the full card if it fits clear of everything, then tighter ones (a wide one first, then a narrow one); only then (a
    // phone held upright with a target up) over a frame
    const comfy = Math.min(w0, Math.max(wMin, 150));
    let r = null;
    for (const over of [false, true]) for (const wm of [comfy, wMin]) for (const tight of [0, 1, 2]) {
      if (!r) { r = place(`${key}|${tight}|${over ? 1 : 0}|${wm}`, L, avoid, o(tight, over, wm)); if (r) r.tight = tight; }
    }
    if (!r) r = { x: Math.round((L.W - w0) / 2), y: prefY, w: w0, tight: 0 };   // no room at all (never seen): where it always went
    const b = chestBody(L, r.w, c, r.tight);
    b.draw(ctx, regions, r.x, r.y);
    return { x: r.x, y: r.y, w: r.w, h: b.H0 };
  }
  function landingCard(ctx, L, regions, ds, avoid) {
    const open = !!(ds.stair && ds.stair.open);
    const buttons = [{ label: W.stop, on: () => H.stop() }, { label: W.walkOut, on: () => H.walkOut() }];
    if (open) buttons.unshift({ label: W.down, scheme: 'ember', on: () => send({ t: 'interact', id: ds.stair.id }) });
    else buttons[0].scheme = 'ember';
    return card(ctx, L, regions, avoid, `landing|${ds.floor}|${open ? 1 : 0}`, { title: `${W.landing}, floor ${ds.floor}`, body: [open ? W.landingOn : W.landingLine], foot: [open ? W.onward : W.notYet], scheme: 'violet', buttons });
  }
  function endCard(ctx, L, regions, c, avoid) {
    const body = [W.deepest(c.deepest), W.bestLine(c.best, c.newBest), W.cls(CLS[c.cls] || c.cls)];
    const foot = [];
    for (const d of c.deep || []) { if (d.name) foot.push(W.deepGot(d.name, d.floor)); if (d.mark) foot.push(W.markGot(d.mark)); }
    if (c.keeps) foot.push(W.keepsCount(c.keeps));
    return card(ctx, L, regions, avoid, `end|${body.join('/')}|${foot.join('/')}`, { title: W.endTitle(c.reason), body, foot, large: true,
      buttons: [{ label: W.back, scheme: 'ember', on: () => H.clearCard() }] });
  }

  /** Returns true when a card is up that wants the phone screen. hudFrom: where this frame's HUD regions begin (ui.js). */
  function draw(ctx, L, regions, hud, me, busy, nowS = 0, hudFrom = 0) {
    S.card = null; S.modal = false;
    if (!H || !H.on()) return false;
    const avoid = hudClear(regions.slice(hudFrom), L);
    const end = H.card && H.card();
    if (end) return endCard(ctx, L, regions, end, avoid) && !!L.touch;
    const ds = hud && hud.descent;
    if (ds && me) {
      S.open = false;
      // the chest card first (the largest), then the chip and Walk out wherever is left (under your frame when it is free)
      const chest = !busy && !me.dead && !ds.landing && ds.chest && ds.chest.choosing ? chestCard(ctx, L, regions, ds.chest, avoid) : null;
      S.card = chest;
      chip(ctx, L, regions, ds, me, nowS, avoid, chest ? [chest] : []);
      if (busy || me.dead) return false;
      if (ds.landing) return landingCard(ctx, L, regions, ds, avoid) && !!L.touch;
      return false;
    }
    if (!me || !nearDoor(H.door, me, H.tiles || 2) || (H.active && H.active())) { S.open = false; return false; }
    if (busy) return false;
    if (S.open) return doorCard(ctx, L, regions, me, hud, avoid) && !!L.touch;
    doorButton(ctx, L, regions, avoid);
    return false;
  }
  function onEvent(ev, me) {
    if (!H || !H.on() || me == null) return;
    if (ev.type === 'descent' && ev.id === me) {
      if (ev.kind === 'floor') toast(W.floor(ev.floor, ev.level));
      else if (ev.kind === 'landing' && !ev.resumed) toast(W.landed);
      else if (ev.kind === 'find' && ev.find && ev.find.kind === 'keep') toast(W.keepFound(ev.find.name));
    } else if (ev.type === 'descent_fail' && ev.id === me && ev.reason === 'not_yet') toast(W.shut);
  }
  // cardRect: the chest card this frame (ui.js puts a toast that would cross it just under it); modal: a blocker is up
  return { draw, onEvent, setHooks: (h) => { H = h; }, S, covers: () => S.open, cardRect: () => S.card, modal: () => S.modal };
}
