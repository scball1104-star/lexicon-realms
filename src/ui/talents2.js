// The Builds 2 talents window (approved stills: qa/out/builds2/BRIEF.md, Scott 2026-11-19 "Ok. Approved."). It replaces
// talents.js for a hero whose class runs Builds 2 (the HUD model carries `builds2`); every other class keeps talents.js.
//
// Driven by data only: src/data/builds2.js BUILDS2[cls] (tracks, nodes, named builds) and SKILL_PICKS[cls]. A class
// joins by adding its tracks there (and to progression.builds2.classes); nothing here names a class.
//
//   six tracks (strengths blue, weaknesses violet), 5 tiers each; tier 3 a fork of two (one side only, an "X vs Y" chip);
//   tier 5 a keystone (double gold frame; 1 at level 10, 2 at 25, 3 at 40); the skill picks (one of two at 1, 3, 6, 14)
//   and the signature pick (one of the class's three at 10; phase 2, 2026-11-19);
//   the gold star on the leaning's next step, "Spend suggested", Undo (the last 3 points, free), Respec (its rules), the
//   auto-spend switch (on by default to level 5), and the free-respec notice for a migrated hero.
//
// Desktop: hover shows the tooltip, click learns, right-click undoes the last point. Phone: a tap pins an item-card style
// card with Learn and Close (the bag card pattern, menus.js itemCard); six columns when they fit at 44 css px, else three
// tabs (Strengths, Weaknesses, Skills). The sim owns the rules (src/sim/builds2.js); this file only mirrors them to colour
// the nodes and word the reasons, and every action is a command (b2_learn, b2_undo, b2_respec, b2_pick, b2_suggest,
// b2_leaning, b2_auto).
import { BUILDS2, SKILL_PICKS, RULES, B2_ABILITIES } from '../data/builds2.js';
import { drawTooltip } from './hud.js';
import { inRect } from './layout.js';
import { abilityInfo, abilityTooltip, abilityName, classInfo, liveStats } from './gamedata.js';
import { PM } from './progression_lazy.js';   // skill links (?links=1) and Epithets (?calling=1): loaded only with a flag
const COUNT = ['', 'one', 'two', 'three', 'four', 'five', 'six'];   // a signature pick with more than three options (the Warden's four, wardencall)

// wardencall2: a content flag that adds a node (?sworn=1, src/data/sworn_content.js) hands the window its own class table;
// unset (every flag off) it is src/data/builds2.js BUILDS2, as before. taming slice 1 (?tame=1) also hands it the flag's
// skills (Beast Bond), which are in no static table; a call without them keeps what an earlier flag gave.
let CLASSES = BUILDS2, EXTRA_AB = {};
export function setB2Classes(classes, abilities) { CLASSES = classes && typeof classes === 'object' ? classes : BUILDS2; if (abilities) EXTRA_AB = { ...EXTRA_AB, ...abilities }; }
export const b2Class = (cls) => (cls && Object.hasOwn(CLASSES, cls) && CLASSES[cls]) || null;
/**
 * The pick slots the window shows: the class's skill picks (one of two) and its first signature pick (one of three, at
 * SIGNATURE_LEVELS[0]; `signature: true`). A signature slot is ready when every one of its skills is built.
 */
// cap 30: the level 25 pick joins the strip from level 20, and the level 1 pick (long taken by then, its skill on the bar)
// leaves it, so the strip keeps five slots and the approved geometry. The level 30 pick joins from 25, and the level 3
// pick leaves it, still five slots. Cap 45 (src/data/builds2_l45.js): the level 45 pick joins from 40 and the level 6
// pick leaves it, still five slots. `level` null: every slot (for lookups).
export const LATE_PICKS_FROM = 20;
export const L30_PICKS_FROM = 25;
export const L45_PICKS_FROM = 40;
export function pickSlots(cls, level = null) {
  const late = level != null && level >= LATE_PICKS_FROM;
  const l30 = level != null && level >= L30_PICKS_FROM;
  const l45 = level != null && level >= L45_PICKS_FROM;
  const out = (SKILL_PICKS[cls] || []).filter((p) => {
    if (level == null) return true;
    if (p.level === 45) return l45;
    if (p.level === 6) return !l45;
    if (p.level === 30) return l30;
    if (p.level === 25) return late;
    if (p.level === 1) return !late;
    if (p.level === 3) return !l30;
    return true;
  });
  const cd = b2Class(cls);
  const sigs = (cd && cd.signatures) || [];
  if (sigs.length) out.push({ level: RULES.signatureLevels[0], options: sigs.map((x) => x.id), axis: cd.signatureAxis || 'Signature skill', ready: sigs.every((x) => x.ready), signature: true });
  return out.sort((a, b) => a.level - b.level);   // in level order, the signature at its own level (Scott, 2026-11-23)
}
/** The skill a hero took in a slot ('' when none): b.picks[level] for a skill pick, the first of b.sigs for the signature. */
export const slotTaken = (build, slot) => (slot.signature ? (build.sigs || []).find((id) => slot.options.includes(id)) || '' : (build.picks || {})[slot.level] || '');
/** Does this HUD model run Builds 2 (the sim says so and the UI has the class's tracks)? */
export const isBuilds2 = (m) => !!(m && m.builds2 && m.player && b2Class(m.player.cls));

// ------------------------------------------------------------------------------------------------ rules, mirrored
// src/sim/builds2.js is the authority (it refuses with b2_fail); this copy colours nodes and words the reasons.
export function trackSpend(cd, ranks) {
  const byTrack = {};
  let spent = 0, keys = 0;
  for (const [id, r] of Object.entries(ranks || {})) {
    const n = cd.nodes[id];
    if (!n || !r) continue;
    byTrack[n.track] = (byTrack[n.track] || 0) + r;
    spent += r;
    if (n.keystone) keys++;
  }
  return { byTrack, spent, keys };
}
export function keystoneSlots(level) {
  if (level < RULES.keystoneLevel) return 0;
  return RULES.keystoneSlots.reduce((k, [from, n]) => (level >= from ? n : k), 0);
}
const tierNeed = (tier) => (tier - 1) * RULES.tierStep;

/**
 * The keystone pips (cap 40, stage 2): one small diamond per slot the rules ever give (3), on the header's second line
 * left of "Spent X of Y" (`spentW` its width). Held = gold, open = lit outline, not yet open = dim. Returns
 * { x, y, w, h, pitch, n } or null when the header has no room left of the text and right of the buttons. Pure (node tests).
 */
export function keystonePips(lay, R, spentW, { touch = false } = {}) {
  const n = RULES.keystoneSlots.reduce((k, [, c]) => Math.max(k, c), 0);
  const pitch = 10, w = n * pitch - 3, h = 7;
  const x = lay.pointsRight - spentW - 8 - w;
  const hy = touch ? Math.floor((lay.headH - 36) / 2) : 0;
  const y = R.y + hy + 27;
  let right = R.x;
  for (const [id, b] of Object.entries(lay.buttons)) if (id !== 'close' && id !== 'leaning' && b && b.y < y + h && b.y + b.h > y) right = Math.max(right, b.x + b.w);
  if (x < right + 4) return null;
  return { x, y, w, h, pitch, n };
}
/** Why one more rank of `id` cannot be taken now ('' when it can), in display order. */
export function nodeWhy(cd, build, level, free, id) {
  const n = cd.nodes[id];
  if (!n) return 'unknown';
  const ranks = (build && build.ranks) || {};
  const r = ranks[id] || 0;
  if (r >= n.maxRanks) return 'maxed';
  if (n.fork && Object.keys(ranks).some((o) => o !== id && ranks[o] > 0 && cd.nodes[o] && cd.nodes[o].track === n.track && cd.nodes[o].tier === n.tier)) return 'fork';
  const sp = trackSpend(cd, ranks);
  if ((sp.byTrack[n.track] || 0) < tierNeed(n.tier)) return 'tier';
  if (n.keystone && level < RULES.keystoneLevel) return 'level';
  if (n.keystone && sp.keys >= keystoneSlots(level)) return 'keystones';
  if (free <= 0) return 'points';
  return '';
}
export function whyText(why, n, t, have = 0) {
  switch (why) {
    case 'tier': return `Needs ${tierNeed(n.tier)} points in ${t.name} (you have ${have})`;
    case 'level': return `Keystones need level ${RULES.keystoneLevel}`;
    case 'keystones': return 'Keystone slots full (1 at 10, 2 at 25, 3 at 40)';
    case 'fork': return `You took the other side of this fork (${t.chip})`;
    case 'points': return 'No points left';
    case 'maxed': return 'Fully learned';
    default: return 'Not now';
  }
}
/** b2_fail reasons as player words (ui.js toasts them). `last`: the command the UI sent last ('undo' | 'respec' | ...). */
export function b2FailText(reason, last = null) {
  const T = {
    max: 'Already at full rank.', points: 'No talent points left.', tier: 'That tier is not open yet.', fork: 'You took the other side of that fork.',
    level: `Keystones need level ${RULES.keystoneLevel}.`, keystones: 'Keystone slots are full (1 at 10, 2 at 25, 3 at 40).', combat: 'Not while in combat.',
    dependency: 'A deeper talent needs that point.', lantern: 'Below level 10 a respec is free at any lantern. Stand by one.',
    range: 'From level 10, respec at your class trainer.', gold: 'Not enough gold.', none: 'No suggested step right now.',
    shield_bag: 'Greatblade needs both hands. Free one bag slot for your shield first.',
    taken: 'You already chose that skill.', unknown: 'You cannot learn that.', off: 'Your class uses the old talents.',
  };
  if (reason === 'empty') return last === 'undo' ? 'Nothing to undo.' : 'Nothing to reset.';
  if (last === 'link' && PM.links && PM.LINK_WORDS.fail[reason]) return PM.LINK_WORDS.fail[reason];   // skill link slots
  if (last === 'calling' && PM.calling && PM.CALLING_WORDS.fail[reason]) return PM.CALLING_WORDS.fail[reason];   // Epithets: choosing at the trainer
  if (PM.calling && (reason === 'epithet' || reason === 'calling')) return PM.CALLING_WORDS.fail[reason];      // Epithets: a node's own refusals
  return T[reason] || null;
}
const rankText = (text, r) => text.replace(/\{r\*([\d.]+)\}/g, (_, k) => String(Math.round(r * Number(k) * 100) / 100));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fill2 = (t, o) => Object.entries(o).reduce((x, [k, v]) => x.replace(`{${k}}`, String(v)), t);
/** A skill's display name: the UI's ability data, else the id without its class ("mender_purify" -> "Purify"). */
export function skillName(id) {
  const n = abilityName(id) || ((B2_ABILITIES[id] || EXTRA_AB[id]) && (B2_ABILITIES[id] || EXTRA_AB[id]).name);
  if (n) return n;
  return id.split('_').slice(1).map(cap).join(' ') || id;
}
const skillIcon = (id) => (abilityInfo(id) || {}).icon || ((B2_ABILITIES[id] || EXTRA_AB[id]) && (B2_ABILITIES[id] || EXTRA_AB[id]).icon) || 'icon_magic';

// ------------------------------------------------------------------------------------------------ geometry (pure)
/** The window on this layer: near full screen on desktop; under the phone's menu bar on a phone. */
export function talents2Rect(L) {
  if (!L.touch) return { x: 8, y: 4, w: 624, h: 352 };
  const top = 2 + L.minHit + 2;
  return { x: 4, y: top, w: L.W - 8, h: L.H - top - 2 };
}

/**
 * Every box the window draws or hits, from the window rect `R`, the class and the touch size `hit` (HUD px for 44 css
 * px; 15 on desktop). Phone: six columns when each fits two 44 px fork targets, else 3 tabs. Pure (node tests).
 */
export function talents2Layout(R, cls, { touch = false, hit = 15, tab = 'strength', level = 1, links = null, view = 'picks', calling = null, main = 'tracks' } = {}) {
  const cd = b2Class(cls);
  const sz = 24, pad = 8;
  const headH = touch ? Math.max(48, hit + 4) : 44;
  const colTop = R.y + headH + 4;
  const step = Math.max(touch ? hit : 37, sz + 10);
  const chipGap = 12;
  const rowsTop = colTop + 30;
  const rowY = [0, step, 2 * step, 3 * step + chipGap, 4 * step + chipGap].map((d) => rowsTop + d);
  const colH = rowY[4] + sz + 14 - colTop;
  // the phone's side column holds the picks: wide enough for a signature's three 44 css px targets
  // with a signature (five slots) the phone's picks go compact: the level beside the icons, no name line (the card names them)
  // skill link slots (?links=1): one row per slot, its options the class's links (`link: true`, `slot`: 0 or 1)
  const linkList = links ? links.levels.map((lv, i) => ({ level: lv, options: [...links.options], link: true, slot: i })) : [];
  const maxOpts = Math.max(2, ...pickSlots(cls, level).map((p) => p.options.length), ...linkList.map((p) => p.options.length));
  const sideW = touch ? Math.max(140, 2 * hit + 30, maxOpts * Math.max(hit, 28) + (pickSlots(cls, level).length > 4 ? 22 : 12)) : 0;
  const colW6 = Math.floor((R.w - 2 * pad - (sideW ? sideW + 4 : 0)) / cd.tracks.length);
  // wardencall2: a fork of three (?sworn=1) needs three targets across a column; forks of two keep today's test exactly
  const forkN = Math.max(2, ...cd.tracks.map((t) => Object.values(cd.nodes).filter((o) => o.track === t.id && o.tier === 3).length));
  const tabs = touch && colW6 < Math.max(96, forkN > 2 ? forkN * hit + (forkN - 1) * 2 + 8 : 2 * hit + 8);
  // Epithets (?calling=1): their view takes the columns' place (desktop and wide phones: `main`; narrow phones: a tab)
  const epView = !!calling && (tabs ? tab === 'epithet' : main === 'epithet');
  const shown = epView ? [] : !tabs ? cd.tracks : tab === 'skills' ? [] : cd.tracks.filter((t) => t.kind === (tab === 'weakness' ? 'weakness' : 'strength'));
  const perRow = tabs ? Math.max(...['strength', 'weakness'].map((k) => cd.tracks.filter((t) => t.kind === k).length)) : cd.tracks.length;
  const sideX = R.x + R.w - pad - sideW;
  const colW = tabs ? Math.floor((sideX - 4 - R.x - pad) / perRow) : colW6;
  const nodeHit = touch ? hit : sz + 4;
  const cols = shown.map((t, i) => {
    const x = R.x + pad + i * colW, mid = x + Math.floor(colW / 2);
    const col = { track: t, x: x + 2, y: colTop, w: colW - 4, h: colH, mid, rows: [] };
    for (let tier = 1; tier <= 5; tier++) {
      const list = Object.values(cd.nodes).filter((o) => o.track === t.id && o.tier === tier).sort((a, b) => (a.fork || '').localeCompare(b.fork || ''));
      const y = rowY[tier - 1];
      // wardencall2: a fork of three (Sworn Company, ?sworn=1) spaces its nodes a touch target apart (desktop: as a fork of
      // two), and packs them closer when the column is too narrow for that (the upright phone): never out of its column
      const gap = list.length > 2 ? Math.max(sz + 4, Math.min(Math.max(nodeHit + 2, sz + 18), Math.floor((colW - 4 - sz) / (list.length - 1))))
        : list.length > 1 ? Math.max(sz + 18, Math.min(nodeHit + 4, Math.floor(colW / 2) - 2)) : 0;
      col.rows.push(list.map((o, k) => {
        const nx = Math.round(col.mid + (k - (list.length - 1) / 2) * gap - sz / 2);
        const cx = nx + sz / 2, cy = y + sz / 2;
        return { id: o.id, tier, x: nx, y, w: sz, h: sz, hit: { x: Math.round(cx - nodeHit / 2), y: Math.round(cy - nodeHit / 2), w: nodeHit, h: nodeHit } };
      }));
    }
    return col;
  });

  // header buttons
  const bh = touch ? hit : 18;
  const bY = R.y + (touch ? Math.floor((headH - hit) / 2) + 1 : 6);
  // talentsfit: at a large touch size (dpr 3, 2 device px per HUD px: 66 HUD px) the narrow ones widen to a full target
  const bw = touch ? { suggest: Math.max(118, hit), undo: Math.max(64, hit), side: Math.max(64, hit) } : { suggest: 108, undo: 56, side: 56 };
  const bx0 = R.x + 252;
  const buttons = { suggest: { x: bx0, y: bY, w: bw.suggest, h: bh } };
  buttons.undo = { x: bx0 + bw.suggest + 6, y: bY, w: bw.undo, h: bh };
  if (!touch || !tabs) buttons.respec = { x: buttons.undo.x + bw.undo + 6, y: bY, w: bw.side, h: bh };
  if (touch && !tabs) buttons.auto = { x: buttons.respec.x + bw.side + 6, y: bY, w: bw.side, h: bh };
  if (touch) buttons.close = { x: R.x + R.w - hit - 4, y: bY, w: hit, h: hit };
  const pointsRight = R.x + R.w - (touch ? hit + 16 : 12);
  // the leaning (tap to change): the hero line, a full touch target tall
  buttons.leaning = touch ? { x: R.x + 50, y: R.y + Math.floor((headH - hit) / 2) + 1, w: 196, h: hit } : { x: R.x + 50, y: R.y + 24, w: 196, h: 14 };
  if (touch) buttons.leaning = { ...buttons.leaning, x: R.x + 50, w: Math.min(196, bx0 - 4 - (R.x + 50)) };
  // Epithets, desktop: Tracks and Epithet, two tabs under the header buttons (the hero line ends at x 246)
  if (calling && !touch) { buttons.viewTracks = { x: bx0, y: R.y + 28, w: 60, h: 15 }; buttons.viewEpithet = { x: bx0 + 64, y: R.y + 28, w: 64, h: 15 }; }

  // the side column (phone): skill picks (six columns) or the tabs, Respec and Auto (tabs)
  let picks = null, tabRects = [];
  const pickList = pickSlots(cls, level);
  const slotsV = (P, rows = pickList) => {
    const isz = 28, pitch = Math.max(hit, isz), off = Math.floor((pitch - isz) / 2);
    // link slots: their rows follow the picks under their own title line (gapL); none (the flag off): today's rows
    const gapL = rows.some((p) => p.link) ? 22 : 0;
    // talentsfit (Scott 2026-11-29): at a large touch size the slots never get shorter than a touch target (they ran
    // into each other); the column grows instead and the window's body scrolls to it
    const rowH = Math.max(pitch, Math.floor((P.h - 22 - gapL) / Math.max(1, rows.length)));
    P.h = Math.max(P.h, 22 + gapL + rows.length * rowH + 2);
    const compact = rowH < 11 + pitch;
    let extra = 0;
    return rows.map((p, i) => {
      if (p.link && !extra) { extra = gapL; P.linkTitleY = P.y + 22 + i * rowH + 5; }
      const sx = P.x + 6, sy = P.y + 22 + i * rowH + extra;
      const ix = compact ? sx + 16 : sx, iy = compact ? sy : sy + 11;
      return { level: p.level, sx, sy: compact ? sy + Math.floor(pitch / 2) - 5 : sy, nameW: compact ? 0 : P.w - 12, isz, signature: !!p.signature, compact, ...(p.link ? { link: true, slot: p.slot } : {}),
        opts: p.options.map((id, k) => ({ id, x: ix + k * pitch + off, y: iy + off, isz, hit: { x: ix + k * pitch, y: iy, w: pitch, h: pitch } })),
        orX: ix + pitch, orY: iy + Math.floor(pitch / 2) - 5 };
    });
  };
  if (!touch) {
    const P = { x: R.x + pad + 2, y: colTop + colH + 4, w: R.w - 2 * pad - 4, h: 46, vertical: false };
    // link slots (desktop): the strip's label becomes two tabs, Skill picks and Links; the Links tab shows the two slots
    const rows = links && view === 'links' ? linkList : pickList;
    if (links) P.tabs = [{ id: 'picks', rect: { x: P.x + 4, y: P.y + 4, w: 64, h: 18 } }, { id: 'links', rect: { x: P.x + 4, y: P.y + 24, w: 64, h: 18 } }];
    // each slot's width follows its option count (a signature offers three)
    const wt = (p) => (p.options.length > 3 ? 3.8 : p.options.length > 2 ? 2.6 : 2);       // three icons fit in 2.6 units, four (the Warden's, wardencall) in 3.8 (3.2 put the fourth on the next slot's label)
    const units = rows.reduce((n, p) => n + wt(p), 0);
    const unit = (P.w - 80) / Math.max(1, units);
    let ux = 0;
    P.slots = rows.map((p) => {
      const sw = Math.floor(unit * wt(p));
      const sx = P.x + 74 + Math.floor(ux * unit), sy = P.y + 4, isz = 20;
      ux += wt(p);
      return { level: p.level, sx, sy, nameW: sw - 6, isz, signature: !!p.signature, ...(p.link ? { link: true, slot: p.slot } : {}),
        opts: p.options.map((id, k) => ({ id, x: sx + 30 + k * 38, y: sy, isz, hit: { x: sx + 30 + k * 38 - 2, y: sy - 2, w: isz + 4, h: isz + 4 } })),
        orX: sx + 30 + isz + 9, orY: sy + 5 };
    });
    picks = P;
  } else if (!tabs) {
    const P = { x: sideX, y: colTop, w: sideW, h: colH, vertical: true };
    P.slots = slotsV(P, pickList.concat(linkList));
    picks = P;
    // Epithets, a wide phone: the Tracks / Epithet switch in the header after Auto (where the training range button goes:
    // that moves after it when there is room, and Help has the range on every phone); under the side column if the
    // header has no room (104: the widest points and spent lines, "Spent 50 of 50" and its keystone dots)
    if (calling) {
      const x = buttons.auto.x + buttons.auto.w + 6, w = Math.max(hit, 80);
      buttons.epithet = pointsRight - 104 - x >= w ? { x, y: bY, w, h: bh } : { x: sideX, y: P.y + P.h + 4, w: sideW, h: hit };
    }
  } else {
    const ids = [['strength', 'Strengths'], ['weakness', 'Weaknesses'], ['skills', 'Skills'], ...(calling ? [['epithet', PM.CALLING_WORDS.tab]] : []), ['respec', null], ['auto', null]];
    const pitch = Math.max(hit + 4, Math.floor(colH / ids.length));   // talentsfit: never closer than a touch target
    tabRects = ids.map(([id, label], i) => ({ id, label, rect: { x: sideX, y: colTop + i * pitch, w: sideW, h: Math.max(hit, pitch - 6) } }));
    for (const t of tabRects) if (t.id === 'respec' || t.id === 'auto') buttons[t.id] = t.rect;
    tabRects = tabRects.filter((t) => t.label);
    if (tab === 'skills') {
      const P = { x: R.x + pad + 2, y: colTop, w: sideX - 6 - R.x - pad, h: colH, vertical: true };
      P.slots = slotsV(P, pickList.concat(linkList));
      picks = P;
    }
  }
  // talentsfit (Scott 2026-11-29, iPhone landscape in Safari: "Can't see the bottom half of skills"): on a phone the
  // tree is as tall as its touch targets need, and a short screen cut its last rows (the keystones, the level 14 pick).
  // Everything under the header (columns, picks, tabs, hint) is the body: when it is taller than the window, the body
  // scrolls (finger drag, wheel) under a fixed header and close button. `scrollMax` 0: it fits, nothing moves.
  // Desktop: no body, no scroll (its 640x360 design always fits).
  // the Epithet view: in the columns' place (the six-column width on desktop, left of the side column on a phone)
  let ep = null;
  if (epView) {
    const area = !touch ? { x: R.x + pad + 2, y: colTop, w: R.w - 2 * pad - 4, h: colH }
      : { x: R.x + pad + 2, y: colTop, w: sideX - 6 - R.x - pad, h: colH };
    ep = PM.epithetLayout(area, cls, { touch, hit, sz, options: calling.options });
  }
  let body = null, scrollMax = 0, hintY = colTop + colH + 8;
  if (touch) {
    body = { x: R.x + 2, y: R.y + headH + 2, w: R.w - 4, h: R.h - headH - 5 };
    const bottoms = [colTop + colH, ...(picks ? [picks.y + picks.h] : []), ...(ep ? ep.panels.map((q) => q.y + q.h) : []), ...Object.values(buttons).filter((b) => b.y >= body.y).map((b) => b.y + b.h), ...tabRects.map((t) => t.rect.y + t.rect.h)];
    const content = Math.max(...bottoms);
    hintY = content + 8;
    const over = content - (body.y + body.h);           // a px or two of a column frame's foot under the edge is no reason to scroll
    if (over > 2) scrollMax = Math.max(over, hintY + 12 - (body.y + body.h));   // scrolled to the end, the hint shows too
  }
  return { mode: tabs ? 'tabs' : 'six', tab: tabs ? tab : null, sz, hit, headH, step, rowY, cols, colTop, colH, picks, buttons, tabs: tabRects,
    pointsRight, hintY, footY: R.y + R.h - 15, body, scrollMax, ...(calling ? { ep } : {}) };
}

/** Is a layout rect in the phone's scrolling body (below the fixed header)? */
export const inBody = (lay, r) => !!lay.body && r.y >= lay.body.y;
/** The scroll that brings rect `r` (unscrolled layer px) fully into the body, the nearest to `scroll`. */
export function scrollTo(lay, r, scroll = 0) {
  if (!lay.body || !lay.scrollMax) return 0;
  const B = lay.body, pad = 4;
  let s = scroll;
  if (r.y - s < B.y + pad) s = r.y - B.y - pad;
  if (r.y + r.h - s > B.y + B.h - pad) s = r.y + r.h - (B.y + B.h - pad);
  return Math.max(0, Math.min(lay.scrollMax, Math.round(s)));
}

/**
 * talentsfit (Scott 2026-11-29: "Skills menu has a star even when no skill points available"): the badge on the phone's
 * talents button, or null. It shows only when there is something to do in the window now: unspent points that a node can
 * take (the count), else a skill pick or signature open at the hero's level that the window shows ('!').
 */
export function talentsBadge(m) {
  if (!isBuilds2(m)) return null;
  const B = m.builds2, p = m.player, cd = b2Class(p.cls);
  const build = B.build || { ranks: {} };
  const free = (B.points && B.points.free) || 0;
  if (free > 0 && Object.keys(cd.nodes).some((id) => !nodeWhy(cd, build, p.level, free, id))) return String(free);
  const shown = pickSlots(p.cls, p.level);
  const open = (B.picks || []).some((o) => o.level <= p.level && (o.signature ? shown.some((s) => s.signature) : shown.some((s) => !s.signature && s.level === o.level)));
  return open ? '!' : null;
}

/** The phone tab a node sits on ('strength' or 'weakness'; null for an unknown id). Wave 9 fixes: on a narrow phone the
 *  window opens on the gold star's tab, and the other tab wears a star while the star is there. */
export function nodeTab(cls, id) {
  const cd = b2Class(cls), o = cd && id ? cd.nodes[id] : null;
  const t = o ? cd.tracks.find((k) => k.id === o.track) : null;
  return t ? (t.kind === 'weakness' ? 'weakness' : 'strength') : null;
}
/** The tab to show: a fresh open (no frame drawn in the last `gap` s) goes to the star's tab; otherwise the one chosen. */
export function openTab(tab, star, cls, { fresh = false, pick = false } = {}) {
  // talentsfit: no star (no points) but a skill pick waiting: a fresh open shows the Skills tab
  if (fresh) return nodeTab(cls, star) || (pick ? 'skills' : 'strength');
  return tab || nodeTab(cls, star) || 'strength';
}

/** Every interactive rect of a layout (overlap and touch-size tests). */
export function layoutTargets(lay) {
  const out = [];
  for (const [id, r] of Object.entries(lay.buttons)) out.push({ id: `button:${id}`, r });
  for (const c of lay.cols) for (const row of c.rows) for (const n of row) out.push({ id: n.id, r: n.hit });
  if (lay.picks) for (const s of lay.picks.slots) for (const o of s.opts) out.push({ id: s.link ? `link:${s.slot}:${o.id}` : `pick:${s.level}:${o.id}`, r: o.hit });
  if (lay.picks && lay.picks.tabs) for (const t of lay.picks.tabs) out.push({ id: `strip:${t.id}`, r: t.rect });
  for (const t of lay.tabs) out.push({ id: `tab:${t.id}`, r: t.rect });
  if (lay.ep) for (const P of lay.ep.panels) for (const n of P.nodes) out.push({ id: `ep:${n.id}`, r: n.hit });
  return out;
}

// ------------------------------------------------------------------------------------------------ tooltips
export function nodeTip(cd, o, build, level, free, { touch = false, pinned = false } = {}) {
  const t = cd.tracks.find((x) => x.id === o.track);
  const r = (build.ranks || {})[o.id] || 0;
  const why = nodeWhy(cd, build, level, free, o.id);
  const have = trackSpend(cd, build.ranks).byTrack[o.track] || 0;
  let body = rankText(o.text, Math.max(1, r));
  if (r > 0 && r < o.maxRanks) body += ` Next rank: ${rankText(o.text, r + 1)}`;
  const lines = [];
  let sub = `${t.name}  Tier ${o.tier}  ${t.kind === 'strength' ? 'Strength' : 'Weakness'} track`;
  if (o.fork) {
    const other = Object.values(cd.nodes).find((x) => x.track === o.track && x.tier === o.tier && x.id !== o.id);
    sub = `${t.name}  Tier ${o.tier} fork`;
    // only the chosen node's details; the other side is just named (Scott 2026-11-20: "just the details for the one selected")
    lines.push(other ? `Fork: taking this closes ${other.name}.` : 'Fork: taking this closes the other side.');
  }
  if (o.keystone) {
    sub = `${t.name}  Tier ${o.tier} keystone`;
    lines.push(`A keystone changes how you play and costs something. Needs level ${RULES.keystoneLevel}; hold 1 at 10, 2 at 25, 3 at 40.`);
  }
  if (t.kind === 'weakness' && o.tier === 1 && t.purpose) lines.push(`${t.purpose}.`);
  let foot;
  if (!why) foot = touch || pinned ? 'Tap Learn to take it (1 point).' : 'Click to learn it (1 point). Your last 3 points undo free.';
  else if (o.keystone && why === 'tier' && level < RULES.keystoneLevel) foot = `Needs ${tierNeed(o.tier)} points in ${t.name} and level ${RULES.keystoneLevel}.`;
  else foot = `${whyText(why, o, t, have)}.`;
  return { title: o.name, right: `Rank ${r}/${o.maxRanks}`, sub, body: cap(body), lines, foot, footColor: why && why !== 'maxed' ? 'red' : 'green' };
}

export function pickTip(m, slot, id, { touch = false } = {}) {
  const level = m.player.level;
  const build = m.builds2.build || {};
  const p = pickSlots(m.player.cls).find((x) => x.level === slot.level) || { options: [], ready: false };
  const taken = slotTaken(build, p);
  const open = (m.builds2.picks || []).some((x) => x.level === slot.level);
  const a = abilityInfo(id) || (B2_ABILITIES[id] ? { ...B2_ABILITIES[id] } : EXTRA_AB[id] ? { ...EXTRA_AB[id] } : null);
  const res = (classInfo(m.player.cls) || {}).resource || 'mana';
  const base = a && p.ready ? abilityTooltip(a, Math.max(level, slot.level), res, liveStats(m)) : null;
  const other = p.options.find((x) => x !== id);
  const tip = base ? { ...base } : { title: skillName(id), body: 'This skill comes in a later update.' };
  tip.right = p.signature ? `Lv ${slot.level} signature` : `Lv ${slot.level} pick`;
  tip.sub = p.signature ? (p.options.length > 3 ? `${p.axis}: one of ${COUNT[p.options.length] || p.options.length}. Two more come at 20 and 35.` : `${p.axis}: one of three. The other two come at 20 and 35.`) : `${p.axis || 'Skill pick'}: ${skillName(id)} or ${other ? skillName(other) : ''}`.trim();
  let foot, ok = false;
  if (!p.ready) foot = 'Comes in a later update.';
  else if (taken === id) { foot = 'You chose this one.'; ok = true; }
  else if ((build.bought || []).includes(id)) { foot = 'Bought at your trainer.'; ok = true; }
  else if (taken && p.signature) foot = 'You chose another signature. This one can be your next, at level 20.';
  else if (taken) foot = 'You chose the other one. Your trainer sells this one for gold.';
  else if (open && p.signature) { foot = `${touch ? 'Tap Learn' : 'Click'} to take it. You get another signature at 20 and the last at 35.`; ok = true; }
  else if (open) { foot = touch ? `Tap Learn to take it. ${other ? skillName(other) : 'The other'} stays at your trainer for gold.` : `Click to take it. ${other ? skillName(other) : 'The other'} stays at your trainer for gold.`; ok = true; }
  else if (level >= slot.level && slot.level === 1) foot = 'Win your first fight to choose.';
  else foot = `Choose one at level ${slot.level}.`;
  tip.foot = foot; tip.footColor = ok ? 'green' : 'red';
  return tip;
}

/**
 * Skill link slots: the tooltip (desktop) or card (phone) for link `id` in slot row `slot`. The HUD's builds2.links view
 * (src/sim/builds2.js linkView) gives what is slotted, which slots are open, and each link's "Works with" line.
 * `can`: the Slot or Remove the window offers ('slot' | 'remove' | '' when neither can be done now).
 */
export function linkTip(m, slot, id, { touch = false } = {}) {
  const L = m.builds2.links, a = B2_ABILITIES[id] || {}, i = slot.slot, lv = L.levels[i];
  const open = !!L.open[i], cur = L.slots[i] || null, other = L.slots.findIndex((x, k) => k !== i && x === id);
  const fill = (t, n) => t.replace('{n}', String(n));
  const tip = { title: a.name || skillName(id), right: `${PM.LINK_WORDS.slot} Lv ${lv}`,
    sub: a.linkKind === 'conversion' ? 'Conversion: changes what named skills are' : 'Link: changes every skill of a kind',
    body: PM.linkLine(a.text), lines: [L.lines && L.lines[id], PM.LINK_WORDS.swapRule].filter(Boolean) };
  let foot, ok = false, can = '';
  if (!open) foot = `${fill(PM.LINK_WORDS.opensAt, lv)}.`;
  else if (L.inCombat) foot = PM.LINK_WORDS.fail.combat;
  else if (!L.atLantern) foot = PM.LINK_WORDS.fail.lantern;
  else if (cur === id) { foot = `${fill(PM.LINK_WORDS.inSlot, lv)} ${touch ? PM.LINK_WORDS.tapRemove : PM.LINK_WORDS.clickRemove}`; ok = true; can = 'remove'; }
  else { foot = `${other >= 0 ? `${fill(PM.LINK_WORDS.inSlot, L.levels[other])} ` : ''}${touch ? PM.LINK_WORDS.tapSlot : PM.LINK_WORDS.clickSlot}`; ok = true; can = 'slot'; }
  if (open && cur === id && !can) foot = `${fill(PM.LINK_WORDS.inSlot, lv)} ${foot}`;
  return { ...tip, foot, footColor: ok ? 'green' : 'red', can };
}

/** drawTooltip's box size for `tip` at width `w` (the same sums), so a tooltip can be placed before it is drawn. */
export function tipSize(tm, tip, w = 214) {
  w = Math.max(w, Math.min(300, tm.textW(tip.title || '', true) + (tip.right ? tm.textW(tip.right) + 10 : 0) + 18));
  const n = (s) => (s ? tm.wrap(s, w - 14).length : 0);
  const sub = n(tip.sub), body = n(tip.body), foot = n(tip.foot);
  const nums = (tip.lines || []).reduce((k, ln) => k + n(ln), 0);
  const h = 8 + 16 + sub * 11 + (nums ? 2 + nums * 11 : 0) + (body ? 2 + body * 11 : 0) + (foot ? 4 + foot * 11 : 0) + 6;
  return { w, h };
}

/** Where the phone card goes: beside the tapped column, away from the finger; Learn and Close under it. */
export function cardPlace(R, lay, at, tipH, L, cw = 250) {
  const leftSide = at.x + at.w / 2 > R.x + R.w / 2;
  const colX = at.colX ?? at.x, colW = at.colW ?? at.w;
  const x = leftSide ? Math.max(R.x + 6, colX - cw - 6) : Math.min(R.x + R.w - cw - 6, colX + colW + 6);
  let y = R.y + lay.headH + 6;
  const maxBottom = L.H - 2 - lay.hit - 2;
  if (y + tipH > maxBottom) y = Math.max(2, maxBottom - tipH);
  const bw = Math.floor((cw - 6) / 2), by = y + tipH + 2;
  return { x, y, w: cw, h: tipH, learn: { x, y: by, w: bw, h: lay.hit }, close: { x: x + bw + 6, y: by, w: bw, h: lay.hit } };
}

const CARD_W = 290;   // the phone card's text width (layer px)

// ------------------------------------------------------------------------------------------------ draw
export function drawTalents2(ctx, env, m, st, regions, act) {
  const { g, charArt, L } = env;
  const touch = !!L.touch;
  const p = m.player, cls = p.cls, cd = b2Class(cls);
  const B = m.builds2, build = B.build || { ranks: {}, undo: [], picks: {}, bought: [] };
  const pts = B.points || { total: p.level, spent: 0, free: p.level, byTrack: {} };
  const R = talents2Rect(L);
  const hit = touch ? L.minHit : 15;
  const star = B.suggested;
  // wave 9 fixes: each time the window opens it shows the gold star's tab (narrow phones), so the star is never hidden
  const now = st.now || 0;
  const fresh = st.b2Seen == null || now - st.b2Seen > 1 || now < st.b2Seen;   // no frame of it in the last second
  st.b2Seen = now;
  const pickWaits = (B.picks || []).length > 0;
  st.b2Tab = openTab(st.b2Tab, star, cls, { fresh, pick: pickWaits });
  const links = (PM.links && B.links) || null;   // skill link slots (?links=1 on the game that runs the sim, words loaded; null: today's window)
  if (!links) st.b2View = 'picks';
  const calling = (PM.calling && B.calling) || null;   // Epithets (?calling=1 on the game that runs the sim, window loaded; null: today's window)
  const starEp = !!(calling && star && PM.callingOfNode(star));
  if (!calling) { st.b2Main = 'tracks'; if (st.b2Tab === 'epithet') st.b2Tab = 'strength'; }
  else if (fresh && starEp) st.b2Tab = 'epithet';   // wave 9 rule: a narrow phone opens on the gold star's tab
  const lay = talents2Layout(R, cls, { touch, hit, tab: st.b2Tab, level: p.level, links, view: st.b2View || 'picks', calling, main: st.b2Main || 'tracks' });
  const free = pts.free;
  // talentsfit: the phone body's scroll; a fresh open scrolls to what waits (the gold star, else an open skill pick)
  if (fresh) st.b2Scroll = openScroll(lay, B, star, free);
  st.b2Scroll = Math.max(0, Math.min(lay.scrollMax || 0, st.b2Scroll || 0));
  const sc = touch ? st.b2Scroll : 0;
  const sel = st.talentSel;
  const hov = !touch && env.hover ? env.hover : null;
  const confirmRespec = st.confirm === 'b2respec';

  g.window(ctx, R.x, R.y, R.w, R.h, 'std', 'blue', 1);
  regions.push({ rect: R, kind: 'window', id: 'talents' });

  // ---- header: portrait, title, hero line (leaning behind a gold star), buttons, points left
  const hy = touch ? Math.floor((lay.headH - 36) / 2) : 0;
  charArt.portrait(ctx, cls, p.look || 0, R.x + 10, R.y + hy + 9, 32, 32);
  g.text(ctx, g.clip(`${p.clsName || (classInfo(cls) || {}).name || cls} Talents`, 196, true), R.x + 50, R.y + hy + 8, 'cream', { large: true });
  const lb = cd.builds.find((b) => b.id === B.leaning) || cd.builds.find((b) => b.id === cd.defaultBuild) || cd.builds[0];
  // the leaning is shown whole (a long one, "Grapple Skirmisher", takes room from the hero's name, never the other way)
  const nameRoom = Math.max(40, Math.min(74, 196 - 22 - g.textW(`   Lv ${p.level}`) - g.textW(lb ? lb.name : '')));
  const subW = g.text(ctx, `${g.clip(p.name || '', nameRoom)}   Lv ${p.level}`, R.x + 50, R.y + hy + 26, 'gray');
  g.icon(ctx, 'icon_star', R.x + 50 + subW + 8, R.y + hy + 24);
  g.text(ctx, g.clip(lb ? lb.name : '', 196 - subW - 22), R.x + 50 + subW + 22, R.y + hy + 26, 'gold');
  regions.push({ rect: lay.buttons.leaning, kind: 'button', label: 'b2:leaning',
    tip: { title: `Leaning: ${lb ? lb.name : ''}`, body: lb ? lb.line : '', foot: `The gold star follows your leaning. ${touch ? 'Tap' : 'Click'} to try the next one.` },
    on: () => {
      const i = cd.builds.indexOf(lb);
      const next = cd.builds[(i + 1) % cd.builds.length];
      act.b2({ t: 'b2_leaning', build: next.id });
    } });
  g.text(ctx, `Points left: ${free}`, lay.pointsRight, R.y + hy + 8, free > 0 ? 'gold' : 'cream', { large: true, align: 'right' });
  const spentS = `Spent ${pts.spent} of ${pts.total}`;
  g.text(ctx, spentS, lay.pointsRight, R.y + hy + 26, 'gray', { align: 'right' });
  // cap 40 (stage 2): the keystone slots, one pip each (held gold, open lit, not yet open dim), with a tip
  const kp = keystonePips(lay, R, g.textW(spentS), { touch });
  if (kp) {
    const held = pts.keystones != null ? pts.keystones : trackSpend(cd, build.ranks || {}).keys;
    const open = pts.keystoneSlots != null ? pts.keystoneSlots : keystoneSlots(p.level);
    for (let i = 0; i < kp.n; i++) {
      const x = kp.x + i * kp.pitch, c = i < held ? '#e8b84a' : i < open ? '#6891d9' : '#3a3f5c';
      g.rect(ctx, x + 2, kp.y, 3, 1, c); g.rect(ctx, x + 1, kp.y + 1, 5, 1, c); g.rect(ctx, x, kp.y + 2, 7, 3, c); g.rect(ctx, x + 1, kp.y + 5, 5, 1, c); g.rect(ctx, x + 2, kp.y + 6, 3, 1, c);
      if (i >= held) g.rect(ctx, x + 2, kp.y + 2, 3, 3, i < open ? '#14101e' : '#22263a');
    }
    const next = RULES.keystoneSlots.find(([from]) => p.level < from);
    regions.push({ rect: { x: kp.x - 2, y: kp.y - 3, w: kp.w + 4, h: kp.h + 6 }, kind: 'info', label: 'b2:keystones',
      tip: { title: `Keystones: ${held} of ${open}`, body: 'You may hold 1 keystone at level 10, 2 at 25 and 3 at 40.', foot: next ? `Next slot at level ${next[0]}.` : 'Every slot is open.' } });
  }

  const btn = (r, label, scheme, icon, on, tip, color = 'cream') => {
    g.window(ctx, r.x, r.y, r.w, r.h, 'thin', scheme, 0.95);
    const lab = g.clip(label, r.w - 8 - (icon ? 14 : 0));
    const tw = g.textW(lab) + (icon ? 14 : 0);
    const tx = r.x + Math.floor((r.w - tw) / 2);
    if (icon) g.icon(ctx, icon, tx, r.y + Math.floor((r.h - 12) / 2));
    g.text(ctx, lab, tx + (icon ? 14 : 0), r.y + Math.floor((r.h - 9) / 2), color);
    regions.push({ rect: r, kind: 'button', on, tip, label: `b2:${label}` });
  };
  const canSuggest = !!star && free > 0;
  btn(lay.buttons.suggest, 'Spend suggested', canSuggest ? 'forest' : 'slate', 'icon_star',
    () => { if (canSuggest) act.b2({ t: 'b2_suggest' }); else act.toast(free > 0 ? 'No suggested step right now.' : 'No points left.'); },
    { title: 'Spend suggested', body: 'Puts one point on the gold star: your leaning\'s next step.' }, canSuggest ? 'cream' : 'dim');
  const nUndo = Math.min(RULES.undo, (build.undo || []).length);
  btn(lay.buttons.undo, `Undo (${nUndo})`, nUndo ? 'blue' : 'slate', null,
    () => { if (nUndo) act.b2({ t: 'b2_undo' }); else act.toast('Nothing to undo.'); },
    { title: 'Undo', body: `Takes back your last point, free. Your last ${RULES.undo} points can be undone, out of combat.` }, nUndo ? 'cream' : 'dim');
  const rc = B.respec || { cost: 0, where: 'lantern' };
  const respecTip = { title: 'Respec', body: 'Takes back every point. Free once after the new talents came in. Below level 10: free at any lantern. From 10: at your class trainer, the first time free, then 10 gold + 5 per level (at most 250).',
    foot: rc.where === 'free' ? 'Your free respec is waiting.' : rc.where === 'lantern' ? 'Free now at any lantern.' : `At your trainer: ${rc.cost ? `${rc.cost} gold` : 'free'}.` };
  const doRespec = () => {
    if (!Object.keys(build.ranks || {}).length && !build.freeRespec) { act.toast('Nothing to reset.'); return; }
    if (rc.where === 'trainer') { act.toast(`From level 10, respec at your class trainer (${rc.cost ? `${rc.cost} gold` : 'free the first time'}).`); return; }
    if (!confirmRespec) { st.confirm = 'b2respec'; return; }
    st.confirm = null;
    act.b2({ t: 'b2_respec' });
  };
  const respecLabel = confirmRespec ? 'Sure?' : build.freeRespec && touch ? 'Free respec' : 'Respec';
  const autoTip = { title: 'Auto-spend', body: `On: each new point goes on the gold star until level ${RULES.autoSpendUntil}, with a note each time.`, foot: `${touch ? 'Tap' : 'Click'} to turn it ${build.auto ? 'off' : 'on'}.` };
  const doAuto = () => act.b2({ t: 'b2_auto', on: !build.auto });
  if (lay.buttons.respec && lay.mode === 'six') btn(lay.buttons.respec, respecLabel, build.freeRespec || confirmRespec ? 'ember' : 'blue', null, doRespec, respecTip);
  if (lay.buttons.auto && lay.mode === 'six') btn(lay.buttons.auto, `Auto: ${build.auto ? 'On' : 'Off'}`, build.auto ? 'forest' : 'slate', null, doAuto, autoTip);
  if (build.freeRespec && !touch && !calling) g.text(ctx, 'New talents: your points came back. One respec is free.', lay.buttons.suggest.x, R.y + 28, 'orange');
  // Epithets: the view switch (desktop: two tabs on the header's second line; a wide phone: one button under the picks)
  const epTab = (r, id, label) => {
    const on = (st.b2Main || 'tracks') === id;
    g.window(ctx, r.x, r.y, r.w, r.h, 'thin', on ? 'ember' : 'blue', 0.95);
    g.text(ctx, g.clip(label, r.w - 8), r.x + r.w / 2, r.y + Math.floor((r.h - 9) / 2), on ? 'gold' : 'cream', { align: 'center' });
    if (!on && id === 'epithet' && starEp) g.icon(ctx, 'icon_star', r.x + r.w - 13, r.y + Math.floor((r.h - 12) / 2));
    regions.push({ rect: r, kind: 'button', label: `b2:view:${id}`, on: () => { st.b2Main = id; st.talentSel = null; },
      tip: id === 'epithet' ? { title: PM.CALLING_WORDS.title, body: PM.CALLING_WORDS.shared, foot: calling.open ? (calling.chosen ? fill2(PM.CALLING_WORDS.points, { spent: calling.spent, cap: calling.cap }) : PM.CALLING_WORDS.choose) : fill2(PM.CALLING_WORDS.offer, { n: calling.level }) } : null });
  };
  if (calling && lay.buttons.viewTracks) { epTab(lay.buttons.viewTracks, 'tracks', PM.CALLING_WORDS.tracksTab); epTab(lay.buttons.viewEpithet, 'epithet', PM.CALLING_WORDS.tab); }
  // Epithets, a wide phone: the Tracks / Epithet switch (in the header here, outside the body's clip; else under the picks)
  const epHead = !!(calling && lay.buttons.epithet && lay.buttons.auto && lay.buttons.epithet.y === lay.buttons.auto.y);
  const epSwitch = () => {
    const r = lay.buttons.epithet, toEp = (st.b2Main || 'tracks') !== 'epithet';
    btn(r, toEp ? PM.CALLING_WORDS.tab : PM.CALLING_WORDS.tracksTab, toEp ? 'blue' : 'ember', toEp && starEp ? 'icon_star' : null, () => { st.b2Main = toEp ? 'epithet' : 'tracks'; st.talentSel = null; st.b2Scroll = 0; }, null);
  };
  if (epHead) epSwitch();
  if (touch && act.range && lay.mode === 'six') {   // the training range, where the header has room for a full target (Help has it on every phone)
    const after = lay.buttons.epithet && lay.buttons.epithet.y === lay.buttons.auto.y ? lay.buttons.epithet : lay.buttons.auto;
    const x = after.x + after.w + 6, room = lay.pointsRight - Math.max(g.textW(`Points left: ${free}`, true), g.textW(spentS) + (kp ? kp.w + 8 : 0)) - 8 - x;
    if (room >= Math.max(hit, 44)) btn({ x, y: lay.buttons.auto.y, w: Math.min(room, 92), h: lay.buttons.auto.h }, room >= 92 ? 'Training range' : 'Range', 'ember', null, () => act.range(), { title: 'Training range', body: 'Try any talent and skill on target dummies.' });
  }
  if (touch) {
    const c = lay.buttons.close;
    g.window(ctx, c.x, c.y, c.w, c.h, 'thin', 'crimson', 0.95);
    g.text(ctx, 'X', c.x + c.w / 2, c.y + Math.floor((c.h - 12) / 2), 'cream', { large: true, align: 'center' });
    regions.push({ rect: c, kind: 'button', on: () => act.close('talents'), label: 'b2:close' });
  }
  g.rect(ctx, R.x + 8, R.y + lay.headH, R.w - 17, 1, '#0e153b');
  g.rect(ctx, R.x + 8, R.y + lay.headH + 1, R.w - 17, 1, '#6891d9');

  // ---- the phone's body (talentsfit): everything below is drawn clipped to it and moved up by the scroll; its regions
  // are moved and clipped the same way after (endBody)
  const n0 = regions.length;
  const Bd = touch ? lay.body : null;
  if (Bd) { ctx.save(); ctx.beginPath(); ctx.rect(Bd.x, Bd.y, Bd.w, Bd.h); ctx.clip(); ctx.translate(0, -sc); }

  // ---- phone tabs (narrow phones): Strengths, Weaknesses, Skills, then Respec and Auto
  if (lay.mode === 'tabs') {
    for (const t of lay.tabs) {
      const on = st.b2Tab === t.id;
      g.window(ctx, t.rect.x, t.rect.y, t.rect.w, t.rect.h, 'thin', on ? 'ember' : t.id === 'weakness' ? 'violet' : 'blue', 0.95);
      g.text(ctx, t.label, t.rect.x + t.rect.w / 2, t.rect.y + Math.floor((t.rect.h - 9) / 2), on ? 'gold' : 'cream', { align: 'center' });
      if (!on && star && (nodeTab(cls, star) === t.id || (t.id === 'epithet' && starEp))) g.icon(ctx, 'icon_star', t.rect.x + t.rect.w - 16, t.rect.y + Math.floor((t.rect.h - 12) / 2));   // wave 9 fixes: the star is on this tab
      regions.push({ rect: t.rect, kind: 'button', label: `b2:tab:${t.id}`, on: () => { if (st.b2Tab !== t.id) st.b2Scroll = 0; st.b2Tab = t.id; st.talentSel = null; } });
    }
    btn(lay.buttons.respec, respecLabel, build.freeRespec || confirmRespec ? 'ember' : 'blue', null, doRespec, respecTip);
    btn(lay.buttons.auto, `Auto: ${build.auto ? 'On' : 'Off'}`, build.auto ? 'forest' : 'slate', null, doAuto, autoTip);
  }

  // ---- the track columns
  const nodeAt = {};
  let hovered = null;
  for (const col of lay.cols) {
    const t = col.track;
    const spentHere = (pts.byTrack || {})[t.id] || 0;
    const strength = t.kind === 'strength';
    g.window(ctx, col.x, col.y, col.w, col.h, 'thin', strength ? 'blue' : 'violet', 0.55);
    g.text(ctx, g.clip(t.name, col.w - 4, true), col.mid, col.y + 3, 'gold', { large: true, align: 'center' });
    g.text(ctx, g.clip(`${strength ? 'Strength' : 'Weakness'}  ${spentHere} pt${spentHere === 1 ? '' : 's'}`, col.w - 4), col.mid, col.y + 19, strength ? 'green' : 'orange', { align: 'center' });
    const rows = col.rows;
    for (let ti = 0; ti < 4; ti++) {
      const a = rows[ti], c = rows[ti + 1];
      if (!a.length || !c.length) continue;
      const lit = spentHere >= (ti + 1) * RULES.tierStep;
      const y0 = a[0].y + lay.sz + 10, y1 = c[0].y - 2;
      const xs = [...a, ...c].map((n) => n.x + lay.sz / 2);
      const busY = Math.round((y0 + y1) / 2) + (ti === 2 ? 4 : 0);
      for (const [color, w] of [['#14101e', 3], [lit ? '#f9d77a' : '#3a3f6b', 1]]) {
        if (a.length === 1 && c.length === 1) g.line(ctx, col.mid, y0, col.mid, y1, color, w);
        else {
          g.line(ctx, Math.min(...xs), busY, Math.max(...xs), busY, color, w);
          for (const n of a) g.line(ctx, n.x + lay.sz / 2, y0, n.x + lay.sz / 2, busY, color, w);
          for (const n of c) g.line(ctx, n.x + lay.sz / 2, busY, n.x + lay.sz / 2, y1, color, w);
        }
      }
    }
    for (const row of rows) for (const n of row) {
      const o = cd.nodes[n.id];
      const r = (build.ranks || {})[o.id] || 0;
      const why = nodeWhy(cd, build, p.level, free, o.id);
      const state = r > 0 ? 'taken' : why ? 'locked' : 'available';
      g.window(ctx, n.x, n.y, lay.sz, lay.sz, 'thin', state === 'taken' ? 'ember' : state === 'available' ? 'blue' : 'slate', 1);
      g.iconIn(ctx, o.icon, n.x, n.y, lay.sz, lay.sz, state === 'locked' ? 0.45 : 1);
      if (state === 'locked') g.scrim(ctx, n.x + 2, n.y + 2, lay.sz - 4, lay.sz - 4, why === 'fork' ? 150 : 90);
      if (o.keystone) { g.outline(ctx, n.x - 2, n.y - 2, n.x + lay.sz + 1, n.y + lay.sz + 1, '#b8862b'); g.outline(ctx, n.x - 3, n.y - 3, n.x + lay.sz + 2, n.y + lay.sz + 2, '#14101e'); }
      if (state === 'taken') g.outline(ctx, n.x - 1, n.y - 1, n.x + lay.sz, n.y + lay.sz, '#f9d77a');
      else if (state === 'available') g.outline(ctx, n.x - 1, n.y - 1, n.x + lay.sz, n.y + lay.sz, '#b6cc58');
      if (star === o.id) g.icon(ctx, 'icon_star', n.x + lay.sz + 3, n.y + 6);
      const canMore = !why;
      g.text(ctx, `${r}/${o.maxRanks}`, n.x + lay.sz / 2 + 1, n.y + lay.sz + 1, r > 0 ? 'gold' : canMore ? 'green' : 'dim', { align: 'center' });
      const isHov = hov && inRect(n.hit, hov.x, hov.y);
      if (isHov || sel === o.id) { g.outline(ctx, n.x - 2, n.y - 2, n.x + lay.sz + 1, n.y + lay.sz + 1, '#fff7d6'); if (isHov) hovered = { kind: 'node', o, n, col }; }
      nodeAt[o.id] = { n, col };
      regions.push({ rect: n.hit, kind: 'talent', id: o.id, label: `b2node:${o.id}`,
        on: (button) => {
          if (touch) { st.talentSel = st.talentSel === o.id ? null : o.id; return; }
          if (button === 2) {
            const last = (build.undo || [])[(build.undo || []).length - 1];
            if (last === o.id) act.b2({ t: 'b2_undo' }); else act.toast(`Right-click undoes your last point${last ? ` (${(cd.nodes[last] || { name: last }).name})` : ''}.`);
            return;
          }
          if (canMore) act.b2({ t: 'b2_learn', node: o.id });
          else act.toast(`${whyText(why, o, t, spentHere)}.`);
        } });
    }
    // the fork: "or" between its two nodes, and its axis chip under them
    const fk = rows[2];
    if (fk.length >= 2) {
      // "or" between each pair (a fork of three, ?sworn=1: two of them, in the gaps when they fit)
      for (let k = 0; k + 1 < fk.length; k++) { const gx = Math.round((fk[k].x + fk[k + 1].x + lay.sz) / 2); if (fk[k + 1].x - fk[k].x - lay.sz >= 10 || fk.length === 2) g.text(ctx, 'or', fk.length === 2 ? col.mid : gx, fk[0].y + 7, 'dim', { align: 'center' }); }
      const chip = g.clip(t.chip || t.axis || '', col.w - 10), cw = g.textW(chip) + 8, cy = fk[0].y + lay.sz + 10;
      g.rect(ctx, col.mid - Math.ceil(cw / 2), cy, cw, 11, '#14101e');
      g.outline(ctx, col.mid - Math.ceil(cw / 2), cy, col.mid - Math.ceil(cw / 2) + cw - 1, cy + 10, strength ? '#4f7fd0' : '#8a63c8');
      g.text(ctx, chip, col.mid, cy + 1, 'cream', { align: 'center' });
    }
  }

  // ---- Epithets: the view in the columns' place
  if (lay.ep) {
    const r = PM.drawEpithet(ctx, g, lay.ep, calling, st, regions, act, { touch, hov, sel, star, inRect });
    if (r.hovered) hovered = r.hovered;
    Object.assign(nodeAt, r.nodeAt);
  }
  if (calling && lay.buttons.epithet && !epHead) epSwitch();

  // ---- skill picks
  const picksAt = {};
  if (lay.picks) {
    const P = lay.picks;
    g.window(ctx, P.x, P.y, P.w, P.h, 'thin', 'blue', 0.6);
    if (P.tabs) {   // link slots, desktop: the strip's two tabs
      const emptyOpen = links.open.some((o, i) => o && !links.slots[i]);
      for (const t of P.tabs) {
        const on = (st.b2View || 'picks') === t.id, r = t.rect;
        g.window(ctx, r.x, r.y, r.w, r.h, 'thin', on ? 'ember' : 'blue', 0.95);
        const lab = t.id === 'links' ? PM.LINK_WORDS.tab : PM.LINK_WORDS.picksTab;
        g.text(ctx, g.clip(lab, r.w - 8), r.x + r.w / 2, r.y + Math.floor((r.h - 9) / 2), on ? 'gold' : 'cream', { align: 'center' });
        if (t.id === 'links' && emptyOpen && !on) g.text(ctx, '!', r.x + r.w - 6, r.y + Math.floor((r.h - 9) / 2), 'gold', { align: 'center' });
        regions.push({ rect: r, kind: 'button', label: `b2:strip:${t.id}`, on: () => { st.b2View = t.id; st.talentSel = null; },
          tip: t.id === 'links' ? { title: PM.LINK_WORDS.title, body: PM.LINK_WORDS.stripHint, foot: PM.LINK_WORDS.swapRule } : { title: PM.LINK_WORDS.picksTab, body: 'One of two at each level.' } });
      }
    } else if (!P.vertical) { g.text(ctx, 'Skill picks', P.x + 8, P.y + 4, 'gold'); g.text(ctx, '(one of two)', P.x + 8, P.y + 15, 'gray'); }
    else g.text(ctx, 'Skill picks', P.x + P.w / 2, P.y + 3, 'gold', { large: true, align: 'center' });
    if (P.vertical && P.linkTitleY != null) g.text(ctx, PM.LINK_WORDS.title, P.x + P.w / 2, P.linkTitleY, 'gold', { large: true, align: 'center' });
    const defs = pickSlots(cls);
    for (const s of P.slots) {
      if (s.link) {   // a link slot row: the class's links, the slotted one lit
        const i = s.slot, open = !!links.open[i], cur = links.slots[i] || null;
        g.text(ctx, s.compact ? String(s.level) : `Lv ${s.level}`, s.sx, s.sy + (P.vertical ? 0 : 1), open ? 'gold' : 'dim');
        for (const o of s.opts) {
          const inSlot = cur === o.id, elsewhere = !inSlot && links.slots.includes(o.id);
          g.window(ctx, o.x, o.y, o.isz, o.isz, 'thin', !open ? 'slate' : inSlot ? 'ember' : 'blue', 1);
          g.iconIn(ctx, skillIcon(o.id), o.x, o.y, o.isz, o.isz, !open ? 0.35 : inSlot ? 1 : elsewhere ? 0.45 : 0.8);
          if (inSlot) g.outline(ctx, o.x - 1, o.y - 1, o.x + o.isz, o.y + o.isz, '#f9d77a');
          else if (open && !cur) g.outline(ctx, o.x - 1, o.y - 1, o.x + o.isz, o.y + o.isz, '#b6cc58');
          const key = `link:${i}:${o.id}`;
          const isHov = hov && inRect(o.hit, hov.x, hov.y);
          if (isHov || sel === key) { g.outline(ctx, o.x - 2, o.y - 2, o.x + o.isz + 1, o.y + o.isz + 1, '#fff7d6'); if (isHov) hovered = { kind: 'link', s, id: o.id, o }; }
          picksAt[key] = { s, o, link: true };
          regions.push({ rect: o.hit, kind: 'talent', id: key, label: `b2link:${i}:${o.id}`,
            on: () => {
              if (touch) { st.talentSel = st.talentSel === key ? null : key; return; }
              const tip = linkTip(m, s, o.id);
              if (tip.can === 'slot') act.b2({ t: 'b2_link', slot: i, link: o.id });
              else if (tip.can === 'remove') act.b2({ t: 'b2_link', slot: i, link: null });
              else act.toast(tip.foot);
            } });
        }
        const line = !open ? PM.LINK_WORDS.opensAt.replace('{n}', String(s.level)) : cur ? skillName(cur) : PM.LINK_WORDS.empty;
        const lc = !open ? 'dim' : cur ? 'gold' : 'gray';
        if (s.compact) { /* compact phone rows: no name line (the card names the link) */ }
        else if (P.vertical) g.text(ctx, g.clip(line, s.nameW - 34), s.sx + 32, s.sy, lc);
        else g.text(ctx, g.clip(line, s.nameW), s.sx, s.sy + s.isz + 4, lc);
        continue;
      }
      const def = defs.find((x) => x.level === s.level) || { options: [], ready: false };
      // cap 30: the signature slot also takes the second signature (level 20): the open signature pick names its level
      const sigOpen = s.signature ? (B.picks || []).find((x) => x.signature) : null;
      const taken = sigOpen ? '' : slotTaken(build, def);
      const open = s.signature ? !!sigOpen : (B.picks || []).some((x) => x.level === s.level);
      const reached = p.level >= s.level;
      g.text(ctx, s.compact ? String(s.level) : `Lv ${s.level}`, s.sx, s.sy + (P.vertical ? 0 : 1), reached ? (s.signature ? 'gold' : 'cream') : 'dim');
      for (const o of s.opts) {
        const isTaken = s.signature ? (build.sigs || []).includes(o.id) : taken === o.id, bought = (build.bought || []).includes(o.id);
        const lit = def.ready && (isTaken || bought || open);
        g.window(ctx, o.x, o.y, o.isz, o.isz, 'thin', !def.ready ? 'slate' : isTaken || bought ? 'ember' : open ? 'blue' : 'slate', 1);
        g.iconIn(ctx, skillIcon(o.id), o.x, o.y, o.isz, o.isz, lit ? 1 : 0.4);
        if (isTaken) g.outline(ctx, o.x - 1, o.y - 1, o.x + o.isz, o.y + o.isz, '#f9d77a');
        else if (open && def.ready) g.outline(ctx, o.x - 1, o.y - 1, o.x + o.isz, o.y + o.isz, '#b6cc58');
        const starred = s.signature ? lb && lb.signature === o.id : lb && lb.picks && lb.picks[s.level] === o.id;
        if (def.ready && open && !taken && starred) g.icon(ctx, 'icon_star', o.x + o.isz - 6, o.y - 6);
        const key = `pick:${s.level}:${o.id}`;
        const isHov = hov && inRect(o.hit, hov.x, hov.y);
        if (isHov || sel === key) { g.outline(ctx, o.x - 2, o.y - 2, o.x + o.isz + 1, o.y + o.isz + 1, '#fff7d6'); if (isHov) hovered = { kind: 'pick', s, id: o.id, o }; }
        picksAt[key] = { s, o };
        regions.push({ rect: o.hit, kind: 'talent', id: key, label: `b2pick:${s.level}:${o.id}`,
          on: () => {
            if (touch) { st.talentSel = st.talentSel === key ? null : key; return; }
            if (open && !taken && !isTaken && def.ready) act.b2({ t: 'b2_pick', level: sigOpen ? sigOpen.level : s.level, ability: o.id });
            else act.toast(pickTip(m, s, o.id).foot);
          } });
      }
      if (!s.signature && !s.compact) g.text(ctx, 'or', s.orX, s.orY, 'dim', { align: 'center' });
      const nm = (id) => skillName(id);
      const both = s.signature ? `Signature: one of ${def.options.length > 3 ? COUNT[def.options.length] || def.options.length : 'three'}` : `${nm(def.options[0])} or ${nm(def.options[1])}`;
      const line = !def.ready ? both : taken ? nm(taken)
        : open ? (s.signature ? ((build.sigs || []).length ? 'Choose your next signature' : 'Choose a signature') : 'Choose one') : both;
      const lc = !def.ready ? 'dim' : taken ? 'gold' : open ? 'green' : 'gray';
      if (s.compact) { /* compact phone slots: no name line (the card names the skill) */ }
      else if (P.vertical) g.text(ctx, g.clip(line, s.nameW - 34), s.sx + 32, s.sy, lc);
      else g.text(ctx, g.clip(line, s.nameW), s.sx, s.sy + s.isz + 4, lc);
    }
  }

  // ---- footer (desktop): close, hint, auto-spend switch; hint line (phone)
  if (!touch) {
    const fy = lay.footY;
    g.icon(ctx, 'btn_key_esc', R.x + 12, fy);
    g.text(ctx, 'Close', R.x + 32, fy, 'white');
    regions.push({ rect: { x: R.x + 8, y: fy - 4, w: 56, h: 18 }, kind: 'button', on: () => act.close('talents'), label: 'b2:close' });
    if (act.range) {                  // the training range (src/range/range_open.js): try a talent before the point is spent
      const tw = g.textW('Training range') + 14, b = { x: R.x + 72, y: fy - 4, w: tw, h: 16 };
      g.window(ctx, b.x, b.y, b.w, b.h, 'thin', 'ember', 0.95);
      g.text(ctx, 'Training range', b.x + Math.floor(tw / 2), fy - 1, 'cream', { align: 'center' });
      regions.push({ rect: b, kind: 'button', label: 'b2:range', on: () => act.range(), tip: { title: 'Training range', body: 'Try any talent and skill on target dummies, and see before and after. Your hero is not changed.' } });
    }
    const epNote = calling && build.freeRespec ? (build.freeRespecWhy === 'calling' ? PM.CALLING_WORDS.freeNote : 'New talents: your points came back. One respec is free.') : null;
    const hintD = epNote || (links && st.b2View === 'links' ? `${PM.LINK_WORDS.clickSlot}  ${PM.LINK_WORDS.swapRule}` : calling && (st.b2Main || 'tracks') === 'epithet' ? PM.CALLING_WORDS.shared : 'Click a lit talent to learn it.  The gold star is your leaning\'s next step.');
    g.text(ctx, calling ? g.clip(hintD, R.w - 260) : hintD, R.x + R.w / 2 + (act.range ? 34 : -30), fy, epNote ? 'orange' : 'gray', { align: 'center' });
    const at = `Auto-spend: ${build.auto ? 'On' : 'Off'}`;
    const aw = g.textW(at);
    g.text(ctx, at, R.x + R.w - 12, fy, build.auto ? 'green' : 'dim', { align: 'right' });
    lay.buttons.autoFoot = { x: R.x + R.w - 12 - aw - 4, y: fy - 4, w: aw + 8, h: 18 };
    regions.push({ rect: lay.buttons.autoFoot, kind: 'button', on: doAuto, tip: autoTip, label: 'b2:auto' });
  } else if (lay.hintY + 10 <= Bd.y + Bd.h + (lay.scrollMax || 0)) {
    const long = build.freeRespec ? 'New talents: your points came back. One respec is free.'
      : 'Tap a talent or a skill to see it.  Your last 3 points undo free.  The gold star is your leaning\'s next step.';
    const short = build.freeRespec ? 'One respec is free.' : 'Tap a talent to see it.  Last 3 points undo free.';
    const hint = g.textW(long) <= R.w - 16 ? long : short;
    g.text(ctx, g.clip(hint, R.w - 16), R.x + R.w / 2, lay.hintY, build.freeRespec ? 'orange' : 'gray', { align: 'center' });
  }
  if (Bd) { ctx.restore(); endBody(ctx, g, lay, st, regions, n0, sc); }

  // ---- the hover tooltip (desktop) or the pinned card (phone): these take the Text size option (wave 6 uiskin); the
  // tree above keeps its small text, its grid is a fixed, tested layout (talents2.test.mjs)
  g.textScope(() => drawCards(ctx, env, m, st, regions, act, { touch, hovered, cd, build, p, free, R, lay, L, sel, nodeAt, picksAt, cls, B, sc }));
}

/** talentsfit: the scroll a fresh open starts at: the gold star's node (points to spend), else the first open skill pick
 *  the window shows, else the top. */
export function openScroll(lay, B, star, free) {
  if (!lay.scrollMax) return 0;
  if (star && free > 0) for (const c of lay.cols) for (const row of c.rows) for (const n of row) if (n.id === star) return scrollTo(lay, { x: n.hit.x, y: n.hit.y, w: n.hit.w, h: n.hit.h + 10 });
  const open = B.picks || [];
  if (lay.picks) for (const s of lay.picks.slots) {
    if (s.link || !open.some((o) => (s.signature ? o.signature : !o.signature && o.level === s.level))) continue;
    const o = s.opts[0];
    if (o) return scrollTo(lay, o.hit);
  }
  return 0;
}

/** talentsfit: after the body is drawn: its regions move up by the scroll and are cut to the body (one wholly outside
 *  is dropped); each carries a finger drag that scrolls, and the body under them drags and wheels too. Then the scroll
 *  bar and, while more lies below, a gold chevron at the body's foot. */
function endBody(ctx, g, lay, st, regions, n0, sc) {
  const Bd = lay.body, max = lay.scrollMax || 0;
  const clamp = (v) => Math.max(0, Math.min(max, v));
  const scrollDrag = max > 0 ? (dx, dy, rec) => { if (rec.scroll0 == null) rec.scroll0 = st.b2Scroll || 0; st.b2Scroll = clamp(rec.scroll0 - Math.round(dy)); } : null;
  const out = [];
  for (const r of regions.splice(n0)) {
    const x0 = Math.max(Bd.x, r.rect.x), y0 = Math.max(Bd.y, r.rect.y - sc);
    const x1 = Math.min(Bd.x + Bd.w, r.rect.x + r.rect.w), y1 = Math.min(Bd.y + Bd.h, r.rect.y - sc + r.rect.h);
    if (x1 <= x0 || y1 <= y0) continue;
    out.push({ ...r, rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, ...(scrollDrag && !r.scrollDrag ? { scrollDrag } : {}) });
  }
  if (scrollDrag) {
    regions.push({ rect: { ...Bd }, kind: 'window', id: 'talents_body', scrollDrag });
    regions.push({ rect: { ...Bd }, kind: 'scroll', scroll: (k) => { st.b2Scroll = clamp((st.b2Scroll || 0) + k * lay.step); } });
  }
  regions.push(...out);
  if (!max) return;
  // the scroll bar: a thin track by the window's right edge, the thumb as long as the share of the body in view
  const tx = Bd.x + Bd.w - 5, ty = Bd.y + 2, th = Bd.h - 4;
  const thumb = Math.max(12, Math.round(th * Bd.h / (Bd.h + max)));
  const at = ty + Math.round((th - thumb) * sc / max);
  g.rect(ctx, tx, ty, 3, th, '#14101e');
  g.rect(ctx, tx, at, 3, thumb, '#b8862b');
  if (sc < max) {
    const cx = Bd.x + Math.floor(Bd.w / 2), cy = Bd.y + Bd.h - 9;
    g.rect(ctx, cx - 11, cy - 1, 23, 9, '#14101e');
    for (let i = 0; i < 4; i++) g.rect(ctx, cx - 6 + i, cy + 1 + i, 13 - 2 * i, 1, '#f9d77a');
  }
}

function drawCards(ctx, env, m, st, regions, act, { touch, hovered, cd, build, p, free, R, lay, L, sel, nodeAt, picksAt, cls, B, sc = 0 }) {
  const { g } = env;
  if (!touch && hovered) {
    const tip = hovered.kind === 'node' ? nodeTip(cd, hovered.o, build, p.level, free) : hovered.kind === 'epnode' ? PM.epNodeTip(B.calling, hovered.id) : hovered.kind === 'link' ? linkTip(m, hovered.s, hovered.id) : pickTip(m, hovered.s, hovered.id);
    const nr = hovered.kind === 'node' || hovered.kind === 'epnode' ? hovered.n : { x: hovered.o.x, y: hovered.o.y, w: hovered.o.isz, h: hovered.o.isz };
    const size = tipSize(g, tip, 230);
    const right = nr.x + nr.w + 20 + size.w < R.x + R.w;
    const ty = Math.max(R.y + 4, Math.min(nr.y - 8, lay.footY - 4 - size.h));
    drawTooltip(g, ctx, tip, right ? nr.x + nr.w + 20 : nr.x - 20 - size.w, ty, { w: 230, W: L.W, H: L.H });
    g.icon(ctx, 'cursor_1', nr.x - 1, nr.y + Math.floor(nr.h / 2) + 1);
  }
  if (touch && sel && (nodeAt[sel] || picksAt[sel])) {
    let tip, at, can, learn, label, icon = null;
    if (nodeAt[sel] && sel.startsWith('ep:') && PM.calling && B.calling) {   // an Epithet node: Learn, like a track node
      const { n, P } = nodeAt[sel], id = sel.slice(3);
      tip = PM.epNodeTip(B.calling, id, { touch: true });
      at = { x: n.x, y: n.y - sc, w: n.w, h: n.h, colX: P.x, colW: P.w };
      can = !!tip.can;
      learn = () => act.b2({ t: 'b2_learn', node: id });
      label = `Learn ${tip.title}`;
      const c = PM.callingOfNode(id);
      icon = c ? (c.nodes.find((x) => x.id === id) || {}).icon : null;
    } else if (nodeAt[sel]) {
      const { n, col } = nodeAt[sel];
      const o = cd.nodes[sel];
      tip = nodeTip(cd, o, build, p.level, free, { touch: true, pinned: true });
      at = { x: n.x, y: n.y - sc, w: n.w, h: n.h, colX: col.x, colW: col.w };
      can = !nodeWhy(cd, build, p.level, free, sel);
      learn = () => act.b2({ t: 'b2_learn', node: sel });
      label = `Learn ${o.name}`;
    } else if (picksAt[sel].link) {   // a link slot's option: Slot or Remove
      const { s, o } = picksAt[sel];
      tip = linkTip(m, s, o.id, { touch: true });
      at = { x: o.x, y: o.y - sc, w: o.isz, h: o.isz, colX: lay.picks.x, colW: lay.picks.w };
      can = !!tip.can;
      learn = () => { act.b2({ t: 'b2_link', slot: s.slot, link: tip.can === 'remove' ? null : o.id }); st.talentSel = null; };
      label = tip.can === 'remove' ? PM.LINK_WORDS.remove : PM.LINK_WORDS.slotIt;
    } else {
      const { s, o } = picksAt[sel];
      tip = pickTip(m, s, o.id, { touch: true });
      const def = pickSlots(cls).find((x) => x.level === s.level) || {};
      at = { x: o.x, y: o.y - sc, w: o.isz, h: o.isz, colX: lay.picks.x, colW: lay.picks.w };
      const sigOpen = s.signature ? (B.picks || []).find((x) => x.signature) : null;     // cap 30: the second signature at 20
      can = !!def.ready && (sigOpen ? !(build.sigs || []).includes(o.id) : (B.picks || []).some((x) => x.level === s.level) && !slotTaken(build, def));
      learn = () => { act.b2({ t: 'b2_pick', level: sigOpen ? sigOpen.level : s.level, ability: o.id }); st.talentSel = null; };
      label = `Learn ${skillName(o.id)}`;
    }
    // the window dims behind the card; a tap on the dim closes it
    const dim = { x: R.x + 4, y: R.y + lay.headH + 2, w: R.w - 8, h: R.h - lay.headH - 6 };
    g.scrim(ctx, dim.x, dim.y, dim.w, dim.h, 200);   // dark enough that the tree does not read through round the card
    regions.push({ rect: dim, kind: 'button', on: () => { st.talentSel = null; }, label: 'b2:card_dim' });
    g.window(ctx, at.x, at.y, at.w, at.h, 'thin', can ? 'blue' : 'slate', 1);
    if (icon) g.iconIn(ctx, icon, at.x, at.y, at.w, at.h, 1);
    else if (nodeAt[sel]) g.iconIn(ctx, cd.nodes[sel].icon, at.x, at.y, at.w, at.h, 1);
    else g.iconIn(ctx, skillIcon(picksAt[sel].o.id), at.x, at.y, at.w, at.h, 1);
    g.outline(ctx, at.x - 2, at.y - 2, at.x + at.w + 1, at.y + at.h + 1, '#fff7d6');
    // one framed card (Scott 2026-11-25: "still isn't clean"): the text and its two buttons inside a single frame, wide
    // enough that the Large text wraps less, the buttons' words centred in them
    const PAD = 8, cw = Math.min(CARD_W, R.w - 22);
    const size = drawTooltip(g, ctx, tip, 0, 0, { w: cw, measure: true });   // the real size in the text size in use
    const card = cardPlace(R, lay, at, size.h + PAD * 2 + 4, L, size.w + PAD * 2);
    const outer = { x: card.x, y: card.y, w: size.w + PAD * 2, h: size.h + 4 + lay.hit + PAD * 2 };
    g.window(ctx, outer.x, outer.y, outer.w, outer.h, 'std', 'blue', 1);
    regions.push({ rect: outer, kind: 'window', id: 'b2card' });
    const box = drawTooltip(g, ctx, tip, outer.x + PAD, outer.y + PAD, { w: size.w, W: L.W, H: L.H, flat: true });
    const cb = (r, text, scheme, color, on, lab) => {
      g.window(ctx, r.x, r.y, r.w, r.h, 'thin', scheme, 0.97);
      g.text(ctx, g.clip(text, r.w - 8), r.x + r.w / 2, r.y + Math.floor(r.h / 2) - g.mid(6), color, { align: 'center' });
      regions.push({ rect: r, kind: 'button', on, label: lab });
    };
    const bw = Math.floor((box.w - 6) / 2), by = box.y + box.h + 4;
    cb({ x: outer.x + PAD, y: by, w: bw, h: lay.hit }, can ? label : 'Locked', can ? 'forest' : 'slate', can ? 'cream' : 'dim', () => { if (can) learn(); else act.toast(tip.foot); }, 'b2:learn');
    cb({ x: outer.x + PAD + bw + 6, y: by, w: box.w - bw - 6, h: lay.hit }, 'Close', 'slate', 'cream', () => { st.talentSel = null; }, 'b2:card_close');
  }
}
