// Renown after the cap (src/data/renown.js, docs/design/PROGRESSION.md). Pure.
//
//   const RN = createRenown(C)
//   RN.grantOverflow(e, amount)   cap overflow XP; may emit `renown` when a level is earned (and `standing` at cap 50)
//   RN.command(e, { t: 'renown_pick', choice })   spend a pending reward
//   RN.command(e, { t: 'renown_pick', recall: true })   start Lantern Recall (Standing 5)
//   RN.command(e, { t: 'renown_pick', title })   show an owned title ('' or null: none; src/sim/titles.js)
//   RN.hud(e)                     the character panel and XP bar (null below the cap with no Renown; `waiting` below it;
//                                 { titlesOnly, titles } for a hero below the cap who owns titles and nothing else)
//   RN.settle(e)                  below the cap, partial Renown XP becomes character XP 1:1 (cap 35 stage 1)
//   RN.restore(e, spec) / RN.saveOf(e)   additive save fields `renown` (with `q`, Standing, and `rd`, the day Lantern
//                                 Recall was last used) and the titles' `titles` and `title` (missing = none)
//   RN.applyGlow(e)               re-attach Lantern Glow after auras load (ink blue from Standing 12)
//   RN.tickPlayer(e)              Lantern Recall's cast; titles earned by state
//   RN.publicOf(e)                snapshot fields for the nameplate: { title } (src/sim/titles.js)
//   standingBagSlots(e)           bag slots a hero's Standing adds (exported, pure: for bagCapacity)
//
// Cap 50 (stage 4, D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 6.2): the rank re-anchors by the cap in force
// (progression.js renown.byCap: 44,240 XP and a 600 gold chest at 50), no new power. Ranks earned while the cap is at
// least 50 also count as Standing (renown.q), with fixed rewards (src/data/renown.js STANDING): a title, the Vellum Grey,
// Lantern Recall, a bag slot, an ink-blue glow, a second title. Lantern Recall is once a day by the world's day
// (state.day, the same clock the dailies use), never the PC clock.
//
// Hooks without a world.js line (the lane owns only this file and its data): the titles module is made here (C.titles);
// Recall and the title pick ride the existing `renown_pick` command; Recall's cast ticks from progression's per-player
// tick, which createRenown wraps once (see `wrapTick` below).
// Numbers live on content.progression.renown (src/data/progression.js, src/data/renown.js). These fallbacks match that
// file so a fixture without the field still runs.
import { createTitles } from './titles.js';
import { SUB, TILE } from './constants.js';

const FALLBACK = { xpToNext: 19200, goldChest: 200, statCap: 10 };
const STATS = ['sta', 'str', 'agi', 'int', 'spi'];
const NAMES = { sta: 'Stamina', str: 'Strength', agi: 'Agility', int: 'Intellect', spi: 'Spirit' };
// Standing and Recall arrive as content.progression.renown.standing / .recall (src/data/renown.js through
// src/data/progression.js; the sim imports only its siblings). Without them: no Standing, a 10 s Recall.
const NO_STANDING = { fromCap: Infinity, rewards: [] };
const rankOf = (S, kind) => ((S.rewards || []).find((w) => w.kind === kind) || { rank: Infinity }).rank;
const tileToSub = (tx, ty) => [tx * TILE + TILE / 2, (ty + 1) * TILE - SUB];
// "outdoors": open land, the kind a mount may ride on by default (src/sim/mounts.js rideable without the zone flag)
const outdoors = (z) => !!z && (z.kind || 'field') === 'field';

function clampInt(v, lo, hi) {
  const n = Math.floor(+v || 0);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/** Bag slots a hero's Standing adds (cfg: content.progression.renown; its standing rewards of kind 'bag'). Pure; 0
 *  without Renown or without Standing data. */
export function standingBagSlots(e, cfg) {
  const q = (e && e.renown && e.renown.q) | 0;
  let n = 0;
  for (const w of ((cfg && cfg.standing) || NO_STANDING).rewards) if (w.kind === 'bag' && q >= w.rank) n += w.slots | 0;
  return n;
}

/** The rank size and gold chest for a cap: the first byCap row whose upToCap is at least the cap; else the flat fields. */
export function renownRank(cfg, cap) {
  const c = cfg || FALLBACK;
  const row = (c.byCap || []).find((r) => cap <= r[0]);
  return { xpToNext: (row && row[1]) || c.xpToNext || FALLBACK.xpToNext, goldChest: (row && row[2]) || c.goldChest || FALLBACK.goldChest };
}

export function createRenown(C) {
  const cfg = (C.P && C.P.renown) || FALLBACK;
  const statCap = cfg.statCap || FALLBACK.statCap;
  const STANDING = cfg.standing || NO_STANDING;
  const RECALL = { castSec: 10, ...(cfg.recall || {}) };
  const RECALL_RANK = rankOf(STANDING, 'recall'), INK_RANK = rankOf(STANDING, 'glow');
  const capNow = () => (C.P && C.P.maxLevel) || 50;
  // the rank in force (the cap is fixed for a world; read each time so a test's copy of the content can differ)
  const rank = () => renownRank(cfg, capNow());
  const now = () => C.state.tick;
  const day = () => (C.state.day | 0);
  const titles = createTitles(C);
  C.titles = titles;

  function ensure(e) {
    if (!e.renown) e.renown = { level: 0, xp: 0, pending: 0, picks: [], glow: false, stats: {}, q: 0 };
    return e.renown;
  }

  function statsUsed(r) {
    let n = 0;
    for (const k of STATS) n += r.stats[k] || 0;
    return n;
  }

  function offer(e) {
    const r = ensure(e);
    const used = statsUsed(r);
    const { xpToNext, goldChest } = rank();
    const choices = [];
    if (used < statCap) {
      for (const id of STATS) choices.push({ id: `stat_${id}`, kind: 'stat', stat: id, label: `+1% ${NAMES[id]}` });
    }
    if (!r.glow && !inkGlow(r)) choices.push({ id: 'glow', kind: 'glow', label: 'Lantern Glow' });   // not once Standing 12 gave it (ink blue)
    choices.push({ id: 'gold', kind: 'gold', label: `${goldChest} gold`, gold: goldChest });
    return { level: r.level, xp: r.xp, need: xpToNext, pending: r.pending, glow: !!r.glow, stats: { ...r.stats }, statsUsed: used, statCap, choices };
  }

  // ---------------------------------------------------------------- Standing (cap 50)
  const standingOn = () => capNow() >= STANDING.fromCap;

  function mountKnown(e, kind) {
    const MT = C.content && C.content.mounts;
    const k = MT && MT.kinds && MT.kinds[kind];
    return !!(k && (e.known || []).includes(k.ability));
  }
  /** The Vellum Grey (lane s4mount's data): taught like a bought mount; owed (false) while the kind is not in content. */
  function grantMount(e, kind) {
    const MT = C.content && C.content.mounts;
    const k = MT && MT.kinds && MT.kinds[kind];
    if (!k || !k.ability || mountKnown(e, kind)) return false;
    const item = Object.keys(MT.byItem || {}).find((id) => MT.byItem[id] === kind);
    if (item && C.mounts && C.mounts.buy) return C.mounts.buy(e, { id: item, reqLevel: 1 }) === null;
    // no item for it (never sold): into the spare skills, as mounts.js teaches a second mount
    if (!(e.known || []).includes(k.ability)) (e.known = e.known || []).push(k.ability);
    if (Array.isArray(e.barOff) && !e.barOff.includes(k.ability)) e.barOff.push(k.ability);
    e.mountPick = kind;
    C.emit({ type: 'mount_learn', id: e.id, kind, name: k.name || kind, ability: k.ability });
    return true;
  }

  /** Give every Standing reward up to renown.q that the hero lacks. Idempotent (titles owned, the mount known, the rest
   *  read q). Returns the rewards reached at exactly `fresh` ranks (for the `standing` event). */
  function applyStanding(e, fresh = null) {
    const r = e.renown;
    const q = (r && r.q) | 0;
    const got = [];
    for (const w of STANDING.rewards) {
      if (q < w.rank) continue;
      if (w.kind === 'title') titles.grant(e, w.title);
      else if (w.kind === 'mount') grantMount(e, w.mount);
      else if (w.kind === 'glow') applyGlow(e);
      if (fresh && fresh.includes(w.rank)) got.push(w.label);
    }
    return got;
  }

  function standingView(e) {
    const q = (e.renown && e.renown.q) | 0;
    if (!q && !standingOn()) return null;
    const next = STANDING.rewards.find((w) => w.rank > q) || null;
    return { q, next: next ? { rank: next.rank, label: next.label } : null, got: STANDING.rewards.filter((w) => w.rank <= q).map((w) => w.label) };
  }

  function grantOverflow(e, amount) {
    if (!e || e.kind !== 'player' || !(amount > 0)) return;
    const r = ensure(e);
    const need = rank().xpToNext;
    r.xp += amount;
    const levels = [];
    while (r.xp >= need) {
      r.xp -= need;
      r.level += 1;
      r.pending += 1;
      levels.push(r.level);
    }
    if (!levels.length) return;
    C.emit({ type: 'renown', id: e.id, levels, level: r.level, pending: r.pending });
    if (standingOn()) {
      const ranks = [];
      for (let i = 0; i < levels.length; i++) { r.q = (r.q | 0) + 1; ranks.push(r.q); }
      const rewards = applyStanding(e, ranks);
      C.emit({ type: 'standing', id: e.id, q: r.q, ranks, rewards });
    }
  }

  function pick(e, choiceId) {
    const r = ensure(e);
    if (r.pending < 1) return { ok: false, reason: 'none' };
    const ch = offer(e).choices.find((c) => c.id === choiceId);
    if (!ch) return { ok: false, reason: 'bad' };
    r.pending -= 1;
    r.picks = [...(r.picks || []), choiceId].slice(-200);
    if (ch.kind === 'stat') {
      r.stats[ch.stat] = (r.stats[ch.stat] || 0) + 1;
      C.stats.recalc(e);
    } else if (ch.kind === 'glow') {
      r.glow = true;
      applyGlow(e);
    } else if (ch.kind === 'gold') {
      e.gold = (e.gold || 0) + ch.gold;
      C.emit({ type: 'gold', id: e.id, amount: ch.gold, total: e.gold, source: 'renown' });
    }
    C.emit({ type: 'renown_pick', id: e.id, choice: choiceId, label: ch.label, pending: r.pending, level: r.level });
    return { ok: true, pending: r.pending, choice: ch };
  }

  function command(e, cmd) {
    if (cmd && cmd.recall) { recall(e); return true; }                       // Lantern Recall (Standing 5)
    if (cmd && Object.prototype.hasOwnProperty.call(cmd, 'title')) { titles.set(e, cmd.title); return true; }   // the title shown
    const r = pick(e, cmd && cmd.choice);
    if (!r.ok) C.emit({ type: 'renown_fail', id: e.id, reason: r.reason, cmd: 'renown_pick' });
    return true;
  }

  // ---------------------------------------------------------------- Lantern Glow (ink blue from Standing 12)
  const inkGlow = (r) => !!r && (r.q | 0) >= INK_RANK;
  function glowDef(ink) {
    return ink
      ? { id: 'renown_glow', name: 'Ink-Blue Lantern Glow', icon: 'icon_lantern', kind: 'buff', duration: null, flags: [], color: 'ink' }
      : { id: 'renown_glow', name: 'Lantern Glow', icon: 'icon_lantern', kind: 'buff', duration: null, flags: [] };
  }
  function applyGlow(e) {
    const r = e && e.renown;
    if (!r || !(r.glow || inkGlow(r))) return;
    if (!e.auras) e.auras = [];
    const ink = inkGlow(r);
    const have = e.auras.find((a) => a.id === 'renown_glow');
    if (have) { if (!!(have.def && have.def.color === 'ink') !== ink) have.def = glowDef(ink); return; }
    e.auras.push({
      id: 'renown_glow', src: e.id, ab: null, stacks: 1,
      startTick: C.state.tick, until: null, nextTick: null, absorb: 0, data: {},
      def: glowDef(ink),
    });
  }

  // ---------------------------------------------------------------- Lantern Recall (Standing 5)
  function recallOpen(e) { return ((e && e.renown && e.renown.q) | 0) >= RECALL_RANK; }
  function recallUsed(e) { const r = e && e.renown; return !!r && r.rd != null && r.rd === day(); }

  function recall(e) {
    const fail = (reason) => { C.emit({ type: 'recall_fail', id: e.id, reason }); return false; };
    if (!e || e.kind !== 'player') return false;
    if (!recallOpen(e)) return fail('locked');
    if (recallUsed(e)) return fail('used');
    if (e.dead) return fail('dead');
    if (e.inCombat) return fail('combat');
    if (e.recall || e.hearth || e.flight) return fail('busy');
    const zones = (C.content && C.content.zones) || {};
    if (!outdoors(zones[e.zone])) return fail('indoors');
    const L = e.lantern;
    if (!L || !outdoors(zones[L.zone])) return fail('no_lantern');
    if (e.cast && C.combat) C.combat.cancelCast(e, 'cancel');
    if (C.mounts && C.mounts.mountOf && C.mounts.mountOf(e)) C.mounts.dismount(e, 'cast');
    e.mx = 0; e.my = 0; e.sitting = 0;
    e.recall = { start: now(), end: now() + Math.round(RECALL.castSec * 20), x: e.x, y: e.y, zone: e.zone };
    C.emit({ type: 'recall_start', id: e.id, endTick: e.recall.end });
    return true;
  }
  function stopRecall(e, reason) {
    if (!e.recall) return;
    e.recall = null;
    C.emit({ type: 'recall_stop', id: e.id, reason });
  }
  function tickRecall(e) {
    const h = e.recall;
    if (!h) return;
    if (e.dead) return stopRecall(e, 'dead');
    if (e.inCombat) return stopRecall(e, 'combat');
    if (e.zone !== h.zone || Math.abs(e.x - h.x) > SUB * 2 || Math.abs(e.y - h.y) > SUB * 2 || e.mx || e.my) return stopRecall(e, 'move');
    if (e.cast || e.hearth || e.flight) return stopRecall(e, 'cast');
    if (now() < h.end) return;
    e.recall = null;
    const zones = C.content.zones;
    const L = e.lantern;
    if (!L || !outdoors(zones[L.zone])) { C.emit({ type: 'recall_stop', id: e.id, reason: 'no_lantern' }); return; }
    let tx = L.x, ty = L.y;
    if (C.spotFree && !C.spotFree(zones[L.zone], tx, ty)) {
      const near = [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1]].find(([dx, dy]) => C.spotFree(zones[L.zone], tx + dx, ty + dy));
      if (near) { tx += near[0]; ty += near[1]; }
    }
    const from = e.zone;
    const [x, y] = tileToSub(tx, ty);
    e.zone = L.zone; e.x = x; e.y = y; e.mx = 0; e.my = 0; e.moving = false; e.target = null; e.forced = null;
    e.renown.rd = day();
    C.emit({ type: 'recall', id: e.id, zone: L.zone, x: tx, y: ty, lantern: L.id || null });
    if (from !== L.zone) {
      C.emit({ type: 'zone', id: e.id, from, to: L.zone, x: tx, y: ty, why: 'recall' });
      if (C.prog && C.prog.onZoneEnter) C.prog.onZoneEnter(e);
    }
  }

  function tickPlayer(e) {
    if (!e || e.kind !== 'player') return;
    if (e.recall) tickRecall(e);
    if ((now() + e.id) % 20 === 0) titles.check(e);   // titles earned by state (reaching the cap)
  }
  // progression's per-player tick runs once a tick for every player, alive or dead (world.js); Renown's rides after it.
  // Wrapped once per world (createRenown runs once, right after createProgression).
  if (C.prog && typeof C.prog.tickPlayer === 'function' && !C.prog.renownTick) {
    const base = C.prog.tickPlayer;
    C.prog.tickPlayer = (e) => { base(e); tickPlayer(e); };
    C.prog.renownTick = true;
  }

  // Cap 35 stage 1 (BRIEF_cap35_millrace.md section 6): when the cap rises past a hero who was earning Renown, only the
  // partial progress (renown.xp) turns into character XP, 1:1, and the normal level-up loop runs (more than one level if
  // it is large). Completed ranks, stats, glow, pending picks, Standing and gold are kept. Runs on load and before each
  // XP grant.
  function settle(e) {
    const r = e && e.renown;
    const cap = capNow();
    if (!r || !(r.xp > 0) || !(e.level < cap)) return 0;
    const moved = r.xp;
    r.xp = 0;
    e.xp = (e.xp || 0) + moved;
    if (C.prog && C.prog.settleLevels) C.prog.settleLevels(e);
    return moved;
  }

  function restore(e, spec) {
    titles.restore(e, spec || {});
    const raw = (spec && spec.renown) || e.renown;
    if (raw && typeof raw === 'object') {
      const stats = {};
      let used = 0;
      for (const k of STATS) {
        const n = clampInt(raw.stats && raw.stats[k], 0, statCap);
        if (n && used + n <= statCap) { stats[k] = n; used += n; }
      }
      // a larger rank (44,240 at 50) needs no migration: saved partial XP is clamped to the rank in force
      const xp = clampInt(raw.xp, 0, rank().xpToNext - 1);
      e.renown = {
        level: clampInt(raw.level, 0, 9999),
        xp,
        pending: clampInt(raw.pending, 0, 9999),
        picks: Array.isArray(raw.picks) ? raw.picks.filter((x) => typeof x === 'string').slice(-200) : [],
        glow: !!raw.glow,
        stats,
        q: clampInt(raw.q, 0, 9999),
        ...(Number.isFinite(raw.rd) ? { rd: raw.rd | 0 } : {}),
      };
      settle(e);
      applyStanding(e);
    }
    titles.check(e);
  }

  function saveOf(e) {
    const out = titles.saveOf(e);
    const r = e && e.renown;
    if (!r) return out;
    if (!r.level && !r.xp && !r.pending && !r.glow && !Object.keys(r.stats || {}).length && !r.q) return out;
    return { ...out, renown: { level: r.level | 0, xp: r.xp | 0, pending: r.pending | 0, picks: [...(r.picks || [])], glow: !!r.glow, stats: { ...r.stats },
      ...(r.q ? { q: r.q | 0 } : {}), ...(r.rd != null ? { rd: r.rd | 0 } : {}) } };
  }

  function hud(e) {
    if (!e || e.kind !== 'player') return null;
    const cap = capNow();
    const below = e.level < cap;
    const tv = titles.view(e);
    const r0 = e.renown;
    // below the cap (cap 35 stage 1): standing only. No fill and no rank progress; ranks wait until the hero is at the cap.
    const empty = !r0 || (!r0.level && !r0.pending && !r0.glow && !Object.keys(r0.stats || {}).length && !r0.q);
    if (below && empty) return tv ? { titlesOnly: true, titles: tv } : null;
    const r = r0 || { level: 0, xp: 0, pending: 0, glow: false, stats: {}, q: 0 };
    const view = below
      ? { level: r.level || 0, xp: 0, need: 0, waiting: true, cap, pending: r.pending || 0, glow: !!r.glow, stats: { ...(r.stats || {}) } }
      : { level: r.level || 0, xp: r.xp || 0, need: rank().xpToNext, pending: r.pending || 0, glow: !!r.glow, stats: { ...(r.stats || {}) } };
    if (view.pending > 0) view.choices = offer(e).choices;
    const sv = standingView(e);
    if (sv) view.standing = sv;
    if (recallOpen(e)) view.recall = { ready: !recallUsed(e) && !e.recall, used: recallUsed(e), casting: e.recall ? { start: e.recall.start, end: e.recall.end } : null };
    if (tv) view.titles = tv;
    return view;
  }

  function publicOf(e) { return titles.publicOf(e); }

  return { grantOverflow, offer, pick, command, applyGlow, restore, saveOf, hud, ensure, settle, tickPlayer, recall, stopRecall, publicOf, applyStanding,
    get xpToNext() { return rank().xpToNext; }, get goldChest() { return rank().goldChest; }, statCap };
}
