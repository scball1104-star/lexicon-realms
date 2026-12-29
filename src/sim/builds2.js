// Builds 2 rules (docs/design/BUILDS_2.md sections 3 and 8; data in src/data/builds2.js). Pure.
//
// A hero runs Builds 2 (e.b2 = true) only when content.progression.builds2.enabled is true AND the class has tracks in
// content.builds2.classes (phase 1: the Mender). Otherwise every function here is a no-op and today's talents run as before.
//
//   const B = createBuilds2(C)
//   B.attach(e, spec)          on addPlayer: e.build from the save (or new); legacy talents retired on a Builds 2 hero
//   B.points(e)                { total, spent, free, byTrack, keystones, keystoneSlots }
//   B.learn / B.undo / B.respec / B.pick / B.setLeaning / B.setAuto / B.spendSuggested   the commands
//   B.suggested(e)             the next node on the hero's leaning (the gold star), or null
//   B.picksOpen(e)             skill picks the hero can make now
//   B.onLevel(e), B.onKill(e)  auto-spend and pick prompts
//   B.trainOffer(e), B.buyBack(e, ability, n)   the skill you did not pick, at your trainer
//
// Events: b2_talent { id, node, ranks, kind: learn | undo | respec | auto, free }, b2_fail { id, what, reason },
// b2_pick { id, level, ability }, b2_pick_ready { id, level, options }, b2_respec { id, cost, free }.
import { TILE, SUB } from './constants.js';
import { distPx, distPxXY } from './geom.js';
import { fitHands, mustStow } from './hands.js';   // greatbag: Greatblade holds the sword in both hands
import { linkTooltip } from './links.js';           // skill link slots: the "Works with" line

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

export function emptyBuild() {
  return { v: 1, ranks: {}, undo: [], picks: {}, bought: [], sigs: [], granted: [], leaning: null, auto: true, respecs: 0,
    freeRespec: false, freeRespecWhy: null, firstKill: false, legacyTalents: null };
}

export function createBuilds2(C) {
  const { state, emit } = C;
  const B2 = C.content.builds2 || null;
  const flag = (C.P && C.P.builds2) || {};
  const R = (B2 && B2.rules) || {};
  const now = () => state.tick;
  const LS = C.content.linkSlots || null;   // skill link slots (?links=1); null: build.links is kept as stored and never read
  const CL = C.content.callings || null;    // Epithets (?calling=1); null: build.calling and build.callingRanks ride along unread
  const epNode = (id) => (CL && CL.nodes[id]) || null;

  const classData = (cls) => (B2 && B2.classes && B2.classes[cls]) || null;
  const enabledFor = (cls) => !!(flag.enabled && classData(cls) && (!flag.classes || flag.classes.includes(cls)));
  const nodeOf = (e, id) => { const n = C.data.b2Index[id]; return n && n.cls === e.cls ? n : null; };
  const picksOf = (cls) => ((B2 && B2.skillPicks) || {})[cls] || [];
  // signature picks (BUILDS_2 3.2): one of the class's three at 10, 20 and 35; only `ready` ones are offered
  const sigLevels = () => R.signatureLevels || [10, 20, 35];
  const sigsOf = (cls) => ((classData(cls) || {}).signatures || []).filter((x) => x.ready);
  const tierNeed = (tier) => (tier - 1) * (R.tierStep || 2);

  function attach(e, spec = {}) {
    const b = spec.build && typeof spec.build === 'object' ? { ...emptyBuild(), ...clone(spec.build) } : emptyBuild();
    for (const k of ['ranks', 'picks']) if (!b[k] || typeof b[k] !== 'object') b[k] = {};
    for (const k of ['undo', 'bought', 'sigs', 'granted']) if (!Array.isArray(b[k])) b[k] = [];
    e.build = b;
    e.b2 = enabledFor(e.cls);
    if (!e.b2) return;
    // a hero who learned skills at the trainer before Builds 2 reached the class: a pick they already cover is taken
    // (and the other side, when known too, counts as bought), so nobody loses a button and no pick is offered twice
    for (const p of picksOf(e.cls)) {
      if (b.picks[p.level]) continue;
      const have = p.options.find((id) => (e.known || []).includes(id));
      if (!have) continue;
      b.picks[p.level] = have;
      const other = p.options.find((id) => id !== have && (e.known || []).includes(id));
      if (other && !b.bought.includes(other)) b.bought.push(other);
    }
    // today's talents are retired (BUILDS_2 8): kept aside, refunded, and a free respec is flagged for the talents screen
    if (e.talents && Object.keys(e.talents).length) {
      b.legacyTalents = { ...(b.legacyTalents || {}), ...e.talents };
      e.talents = {};
      b.freeRespec = true; b.freeRespecWhy = b.freeRespecWhy || 'builds2';
    }
    // drop ranks the data no longer has (a renamed node), and anything the rules no longer allow
    for (const id of Object.keys(b.ranks)) if (!nodeOf(e, id) || !(b.ranks[id] > 0)) delete b.ranks[id];
    if (CL) cleanCalling(e);   // Epithets (flag on): an over-spent build (points spent in a flag-off game) gets its Epithet points back
    if (!legal(e, b.ranks)) { b.ranks = {}; b.undo = []; b.freeRespec = true; b.freeRespecWhy = b.freeRespecWhy || 'rules'; }
    for (const id of b.sigs) if (C.data.abilities[id] && !e.known.includes(id)) C.prog.learn(e, id);
    if (LS && b.links != null) b.links = cleanLinks(e, b.links);   // link slots (flag on): an unknown or other class's id is dropped
    C.data.forget(e.id);
    syncGrants(e);
  }

  /**
   * +skill nodes (Gate Charge, Vellum Ward, Field Dressing, Kick, Ink Lash): the skill is known while the node is held.
   * A skill the hero also has from a pick, a purchase or a signature is never taken away.
   */
  function syncGrants(e) {
    if (!e.b2 || !e.build) return;
    const b = e.build;
    const want = C.data.talentInfo(e).grants.filter((id) => C.data.abilities[id]);
    for (const id of want) if (!e.known.includes(id)) { C.prog.learn(e, id); if (!b.granted.includes(id)) b.granted.push(id); emit({ type: 'b2_grant', id: e.id, ability: id, on: true }); }
    const keep = new Set([...Object.values(b.picks), ...b.bought, ...b.sigs]);
    for (const id of [...b.granted]) {
      if (want.includes(id)) continue;
      b.granted = b.granted.filter((x) => x !== id);
      if (keep.has(id)) continue;
      e.known = e.known.filter((x) => x !== id);
      C.prog.dropFromBar(e, id);
      emit({ type: 'b2_grant', id: e.id, ability: id, on: false });
    }
  }

  // ------------------------------------------------------------------------------------------------ points
  function keystoneSlots(level) {
    if (level < (R.keystoneLevel || 10)) return 0;
    let n = 0;
    for (const [from, k] of R.keystoneSlots || []) if (level >= from) n = k;
    return n;
  }
  function points(e) {
    const total = e.b2 ? e.level * (R.pointsPerLevel || 1) : 0;
    const byTrack = {};
    let spent = 0, keystones = 0;
    for (const [id, r] of Object.entries((e.build && e.build.ranks) || {})) {
      const n = nodeOf(e, id);
      if (!n) continue;
      byTrack[n.track] = (byTrack[n.track] || 0) + r;
      spent += r;
      if (n.keystone) keystones++;
    }
    let calling = null;
    if (CL) {
      const cs = callingSpent(e);
      spent += cs;
      const c = C.data.callingOf(e);
      if (c) byTrack[`ep_${c.id}`] = cs;
      calling = { id: c ? c.id : null, spent: cs, cap: callingCap(e) };
    }
    return { total, spent, free: total - spent, byTrack, keystones, keystoneSlots: keystoneSlots(e.level), ...(CL ? { calling } : {}) };
  }

  /** Is this set of ranks a legal build for `e` (tiers, forks, keystones, max ranks, points)? */
  function legal(e, ranks) {
    let spent = 0, keys = 0;
    const forks = {};
    for (const [id, r] of Object.entries(ranks)) {
      if (!r) continue;
      const n = nodeOf(e, id);
      if (!n || r > n.maxRanks) return false;
      spent += r;
      let below = 0;
      for (const [id2, r2] of Object.entries(ranks)) { const m = nodeOf(e, id2); if (m && m.track === n.track && m.tier < n.tier) below += r2; }
      if (below < tierNeed(n.tier)) return false;
      if (n.fork) { const k = `${n.track}:${n.tier}`; if (forks[k]) return false; forks[k] = true; }
      if (n.keystone) keys++;
    }
    if (keys > keystoneSlots(e.level)) return false;
    return spent + (CL ? callingSpent(e) : 0) <= e.level * (R.pointsPerLevel || 1);
  }

  /** Why `e` cannot take one more rank of `id` now ('' when it can). */
  function whyNot(e, id) {
    if (!e.b2) return 'off';
    if (epNode(id)) return epWhyNot(e, id);
    const n = nodeOf(e, id);
    if (!n) return 'unknown';
    const r = e.build.ranks[id] || 0;
    if (r >= n.maxRanks) return 'max';
    const pts = points(e);
    if (pts.free <= 0) return 'points';
    if ((pts.byTrack[n.track] || 0) < tierNeed(n.tier)) return 'tier';
    if (n.fork) for (const [id2, r2] of Object.entries(e.build.ranks)) { const m = nodeOf(e, id2); if (r2 && m && m.id !== n.id && m.track === n.track && m.tier === n.tier) return 'fork'; }
    if (n.keystone) {
      if (e.level < (R.keystoneLevel || 10)) return 'level';
      if (pts.keystones >= pts.keystoneSlots) return 'keystones';
    }
    return '';
  }

  function changed(e) {
    C.data.forget(e.id);
    fitHands(C.content, e, { emit, tick: state.tick });   // Greatblade taken or given up: the shield off, or back on
    C.stats.recalc(e);
    e.hp = Math.min(e.hp, e.hpMax);
    syncGrants(e);
  }
  const fail = (e, what, reason) => { emit({ type: 'b2_fail', id: e.id, what: what || null, reason }); return false; };

  function learn(e, cmd, kind = 'learn') {
    const id = cmd.node;
    const why = whyNot(e, id);
    if (why) return fail(e, id, why);
    if (mustStow(C.content, e, nodeOf(e, id))) return fail(e, id, 'shield_bag');   // the shield needs a bag slot: never lost
    const b = e.build;
    if (epNode(id)) b.callingRanks = { ...(b.callingRanks || {}), [id]: ((b.callingRanks || {})[id] || 0) + 1 };   // an Epithet node
    else b.ranks[id] = (b.ranks[id] || 0) + 1;
    b.undo.push(id);
    while (b.undo.length > (R.undo || 3)) b.undo.shift();
    changed(e);
    emit({ type: 'b2_talent', id: e.id, node: id, ranks: epNode(id) ? b.callingRanks[id] : b.ranks[id], kind, free: points(e).free });
    return true;
  }

  /** Take back the last point spent (one of the last 3), free, out of combat. */
  function undo(e) {
    if (!e.b2) return fail(e, null, 'off');
    if (e.inCombat) return fail(e, null, 'combat');
    const b = e.build;
    const id = b.undo[b.undo.length - 1];
    if (id && epNode(id) && CL) return epUndo(e, id);   // an Epithet point
    if (!id || !(b.ranks[id] > 0)) return fail(e, null, 'empty');
    const next = { ...b.ranks, [id]: b.ranks[id] - 1 };
    if (!next[id]) delete next[id];
    if (!legal(e, next)) return fail(e, id, 'dependency');
    b.undo.pop();
    b.ranks = next;
    changed(e);
    emit({ type: 'b2_talent', id: e.id, node: id, ranks: next[id] || 0, kind: 'undo', free: points(e).free });
    return true;
  }

  // ------------------------------------------------------------------------------------------------ respec
  function atLantern(e) {
    const z = C.content.zones[e.zone];
    for (const l of (z && z.lanterns) || []) {
      const lx = l.x * TILE + TILE / 2, ly = (l.y + 1) * TILE - SUB;
      if (distPxXY(e.x, e.y, lx, ly) <= (R.lanternReach || 96)) return true;
    }
    return false;
  }
  function trainerNear(e, npcId) {
    for (const u of state.ents) {
      if (u.kind !== 'npc' || u.zone !== e.zone || (npcId != null && u.id !== npcId)) continue;
      if (C.prog.trainerCls(u) === e.cls && distPx(e, u) <= C.INTERACT_RANGE_PX) return u;
    }
    return null;
  }
  /** What a full respec costs `e` now, and where: { cost, where: 'free' | 'lantern' | 'trainer' }. */
  function respecCost(e) {
    const b = e.build;
    if (b.freeRespec) return { cost: 0, where: 'free' };
    if (e.level < (R.freeRespecBelow || 10)) return { cost: 0, where: 'lantern' };
    const r = R.respec || {};
    if (r.firstFree && !(b.respecs > 0)) return { cost: 0, where: 'trainer' };
    return { cost: Math.min(r.cap || 250, (r.base || 10) + (r.perLevel || 5) * e.level), where: 'trainer' };
  }
  function respec(e, cmd = {}) {
    if (!e.b2) return fail(e, null, 'off');
    if (e.inCombat) return fail(e, null, 'combat');
    const b = e.build;
    if (!Object.keys(b.ranks).length && !b.freeRespec && !(CL && callingSpent(e) > 0)) return fail(e, null, 'empty');
    const rc = respecCost(e);
    if (rc.where === 'lantern' && !atLantern(e)) return fail(e, null, 'lantern');
    if (rc.where === 'trainer') {
      if (!trainerNear(e, cmd.npc)) return fail(e, null, 'range');
      if ((e.gold || 0) < rc.cost) return fail(e, null, 'gold');
      e.gold = (e.gold || 0) - rc.cost;
      b.respecs = (b.respecs || 0) + 1;
    }
    const wasFree = !!b.freeRespec;
    b.freeRespec = false;
    b.ranks = {};
    b.undo = [];
    if (CL && b.callingRanks) b.callingRanks = {};   // Epithets: a respec refunds its points too (the Epithet itself is kept)
    changed(e);
    emit({ type: 'b2_respec', id: e.id, cost: rc.cost, where: rc.where, free: points(e).free, freeRespecUsed: wasFree, gold: e.gold || 0 });
    return true;
  }

  // ------------------------------------------------------------------------------------------------ skill picks
  function sigOpen(e) {
    const b = e.build;
    const lv = sigLevels();
    const i = b.sigs.length;
    if (i >= lv.length || e.level < lv[i]) return null;
    const options = sigsOf(e.cls).map((x) => x.id).filter((id) => !b.sigs.includes(id) && C.data.abilities[id]);
    return options.length ? { level: lv[i], options, signature: true, axis: (classData(e.cls) || {}).signatureAxis || 'Signature skill' } : null;
  }
  function picksOpen(e) {
    if (!e.b2) return [];
    const b = e.build;
    const out = picksOf(e.cls).filter((p) => p.ready && e.level >= p.level && !b.picks[p.level] && (p.level > 1 || b.firstKill || e.level >= 2))
      .map((p) => ({ level: p.level, options: [...p.options], axis: p.axis }));
    const sg = sigOpen(e);
    if (sg) out.push(sg);
    return out.sort((a, b2) => a.level - b2.level);
  }
  function pickSignature(e, cmd) {
    const sg = sigOpen(e);
    if (!sg || sg.level !== (cmd.level | 0)) return fail(e, cmd.ability, e.build.sigs.includes(cmd.ability) ? 'taken' : 'level');
    if (!sg.options.includes(cmd.ability)) return fail(e, cmd.ability, e.build.sigs.includes(cmd.ability) ? 'taken' : 'unknown');
    e.build.sigs.push(cmd.ability);
    C.prog.learn(e, cmd.ability);
    emit({ type: 'b2_pick', id: e.id, level: sg.level, ability: cmd.ability, signature: true });
    return true;
  }
  function pick(e, cmd) {
    if (!e.b2) return fail(e, cmd.ability, 'off');
    if (sigLevels().includes(cmd.level | 0) && !picksOf(e.cls).some((x) => x.level === (cmd.level | 0))) return pickSignature(e, cmd);
    const p = picksOf(e.cls).find((x) => x.level === (cmd.level | 0));
    if (!p || !p.ready) return fail(e, cmd.ability, 'unknown');
    if (!p.options.includes(cmd.ability)) return fail(e, cmd.ability, 'unknown');
    if (!picksOpen(e).some((x) => x.level === p.level)) return fail(e, cmd.ability, e.build.picks[p.level] ? 'taken' : 'level');
    if (!C.data.abilities[cmd.ability]) return fail(e, cmd.ability, 'unknown');
    e.build.picks[p.level] = cmd.ability;
    C.prog.learn(e, cmd.ability);
    emit({ type: 'b2_pick', id: e.id, level: p.level, ability: cmd.ability, ...(C.data.abilities[cmd.ability].passive ? { passive: true } : {}) });
    return true;
  }
  /** The skills a Builds 2 hero may buy at the trainer: the side of a pick they did not take, at the buy-back price. */
  function trainOffer(e) {
    const out = [];
    for (const p of picksOf(e.cls)) {
      if (!p.ready || !e.build.picks[p.level]) continue;
      for (const id of p.options) {
        if (id === e.build.picks[p.level]) continue;
        const cost = (R.buyBack || {})[p.level] ?? 0;
        out.push({ ability: id, level: p.level, cost, known: e.known.includes(id), canLearn: !e.known.includes(id) && (e.gold || 0) >= cost, buyBack: true });
      }
    }
    return out;
  }
  function buyBack(e, ability, npc) {
    const o = trainOffer(e).find((x) => x.ability === ability);
    if (!o) return 'unknown';
    if (o.known) return 'known';
    if ((e.gold || 0) < o.cost) return 'gold';
    e.gold -= o.cost;
    C.prog.learn(e, ability);
    if (!e.build.bought.includes(ability)) e.build.bought.push(ability);
    emit({ type: 'train', id: e.id, ability, cost: o.cost, gold: e.gold, npc: npc ? npc.id : null, buyBack: true });
    return '';
  }

  // ------------------------------------------------------------------------------------------------ leaning, suggested, auto-spend
  function leaningOf(e) {
    const cd = classData(e.cls);
    if (!cd) return null;
    return cd.builds.find((x) => x.id === e.build.leaning) || cd.builds.find((x) => x.id === cd.defaultBuild) || cd.builds[0] || null;
  }
  /** The next node on the leaning's path that the hero has not reached and can take now (the gold star). */
  function suggested(e) {
    if (!e.b2) return null;
    const ep = CL ? epSuggested(e) : null;   // Epithets: with one chosen, its path first while it has points
    if (ep) return ep;
    const lb = leaningOf(e);
    if (!lb) return null;
    const want = {};
    for (const id of lb.path) {
      want[id] = (want[id] || 0) + 1;
      if ((e.build.ranks[id] || 0) >= want[id]) continue;
      return whyNot(e, id) ? null : id;
    }
    return null;
  }
  function spendSuggested(e) {
    const id = suggested(e);
    if (!id) return fail(e, null, 'none');
    return learn(e, { node: id });
  }
  function setLeaning(e, cmd) {
    const cd = classData(e.cls);
    if (!e.b2 || !cd) return fail(e, cmd.build, 'off');
    if (cmd.build != null && !cd.builds.some((x) => x.id === cmd.build)) return fail(e, cmd.build, 'unknown');
    e.build.leaning = cmd.build || null;
    emit({ type: 'b2_leaning', id: e.id, build: e.build.leaning });
    return true;
  }
  function setAuto(e, cmd) { if (!e.b2) return fail(e, null, 'off'); e.build.auto = !!cmd.on; emit({ type: 'b2_auto', id: e.id, on: e.build.auto }); return true; }

  /** Auto-spend (on by default to level 5): each new point goes on the suggested path, with a banner event. */
  function autoSpend(e) {
    if (!e.b2 || !e.build.auto || e.level > (R.autoSpendUntil || 5)) return;
    for (let guard = 0; guard < 20 && points(e).free > 0; guard++) {
      const id = suggested(e);
      if (!id || !learn(e, { node: id }, 'auto')) break;
    }
  }
  function onLevel(e) {
    if (!e.b2) return;
    autoSpend(e);
    for (const p of picksOpen(e)) if (p.level === e.level) emit({ type: 'b2_pick_ready', id: e.id, level: p.level, options: p.options });
  }
  function onKill(e) {
    if (!e.b2 || e.build.firstKill) return;
    e.build.firstKill = true;
    autoSpend(e);
    for (const p of picksOpen(e)) emit({ type: 'b2_pick_ready', id: e.id, level: p.level, options: p.options });
  }

  // ------------------------------------------------------------------------------------------------ skill link slots
  // ?links=1 (src/data/link_slots.js): content.linkSlots. Two slots (levels 20 and 40); each holds one of the class's links.
  // Slotting, swapping and emptying are free, out of combat, at a lantern (the report's recommended rules). The sim reads
  // build.links in src/sim/data.js (linksSlotted); with the flag off a stored list rides along untouched.
  function cleanLinks(e, list) {
    const mine = LS.byClass[e.cls] || [], out = [];
    for (let i = 0; i < LS.levels.length; i++) {
      const id = Array.isArray(list) ? list[i] : null;
      out.push(typeof id === 'string' && mine.includes(id) && C.data.abilities[id] && !out.includes(id) ? id : null);
    }
    return out;
  }
  /** b2_link { slot: 0 | 1, link: id | null }: slot a link (from the other slot too: it moves), or empty the slot. */
  function setLink(e, cmd = {}) {
    if (!LS || !e.b2) return fail(e, cmd.link || null, 'off');
    const i = cmd.slot | 0, lv = LS.levels[i];
    if (lv == null || i !== cmd.slot) return fail(e, cmd.link || null, 'unknown');
    if (e.level < lv) return fail(e, cmd.link || null, 'level');
    const id = cmd.link == null || cmd.link === '' ? null : cmd.link;
    if (id != null && !((LS.byClass[e.cls] || []).includes(id) && C.data.abilities[id])) return fail(e, id, 'unknown');
    if (e.inCombat) return fail(e, id, 'combat');
    if (!atLantern(e)) return fail(e, id, 'lantern');
    const b = e.build;
    const cur = cleanLinks(e, b.links);
    if (cur[i] === id) return fail(e, id, 'same');
    const was = cur[i];
    if (id != null) for (let k = 0; k < cur.length; k++) if (cur[k] === id) cur[k] = null;   // from the other slot: it moves
    cur[i] = id;
    b.links = cur;
    changed(e);
    emit({ type: 'b2_link', id: e.id, slot: i, link: id, was: was || null });
    return true;
  }
  /** The HUD's view of the slots (null with the flag off): what is slotted, the class's links, the "Works with" lines. */
  const linkLines = new Map();      // hero id -> { key, lines }: the lines cost a probe per skill, so only when the build changes
  function linkView(e) {
    if (!LS || !e.b2) return null;
    const ids = LS.byClass[e.cls] || [];
    const info = C.data.talentInfo(e);
    const key = `${info.key}|${e.level}|${(e.known || []).join(',')}`;
    let c = linkLines.get(e.id);
    if (!c || c.key !== key) {
      const lines = {}, works = {};
      for (const id of ids) { lines[id] = linkTooltip(C.data, e, id); works[id] = C.data.abilities[id] && C.data.abilities[id].linkKind === 'link' ? C.data.linkTargets(e, id) : []; }
      c = { key, lines, works, changed: { ...info.linked } };
      for (const id of e.known || []) if (C.data.abilities[id] && !C.data.abilities[id].passive) C.data.ability(e, id);   // fills info.linked
      c.changed = Object.fromEntries(Object.entries(info.linked).map(([k, v]) => [k, v.filter((x) => ids.includes(x))]).filter(([, v]) => v.length));
      linkLines.set(e.id, c);
    }
    const slots = cleanLinks(e, e.build.links);
    return { levels: [...LS.levels], slots, open: LS.levels.map((lv) => e.level >= lv), options: [...ids], lines: c.lines, works: c.works, changed: c.changed,
      atLantern: atLantern(e), inCombat: !!e.inCombat };
  }

  // ------------------------------------------------------------------------------------------------ Epithets
  // ?calling=1 (src/data/callings.js): content.callings. At 40 the class trainer offers the class's Epithets; the hero's
  // points from 41 go into the Epithet or the tracks (shared, no new points), at most level - 40 into the Epithet.
  // build.calling (an id) and build.callingRanks ({ node: ranks }) are optional fields: with the flag off they ride along
  // in the save untouched, and an unknown id plays as none (data.js callingOf).
  const callingCap = (e) => (CL ? Math.max(0, e.level - (CL.pointsFrom - 1)) : 0);
  const epTierNeed = (tier) => (tier - 1) * (CL.tierStep || 2);
  /** Points in the hero's Epithet (only the chosen one's nodes, and only when it applies: its class, from 40). */
  function callingSpent(e) { let n = 0; for (const [, r] of C.data.callingRanked(e)) n += r; return n; }
  /** Is this set of Epithet ranks legal for `e` (the chosen Epithet's nodes, max ranks, tiers, the level - 40 cap)? */
  function epLegal(e, ranks) {
    const c = C.data.callingOf(e);
    let spent = 0;
    for (const [id, r] of Object.entries(ranks || {})) {
      if (!r) continue;
      const n = epNode(id);
      if (!c || !n || n.calling !== c.id || r > n.maxRanks || r !== (r | 0) || r < 0) return false;
      spent += r;
    }
    for (const [id, r] of Object.entries(ranks || {})) {
      if (!r) continue;
      const n = epNode(id);
      let below = 0;
      for (const [id2, r2] of Object.entries(ranks)) { const m = epNode(id2); if (m && m.tier < n.tier) below += r2; }
      if (below < epTierNeed(n.tier)) return false;
    }
    return spent <= callingCap(e);
  }
  function cleanCalling(e) {
    const b = e.build;
    if (b.callingRanks == null && b.calling == null) return;
    if (b.callingRanks != null && (typeof b.callingRanks !== 'object' || Array.isArray(b.callingRanks))) b.callingRanks = {};
    if (!b.callingRanks) return;
    const c = C.data.callingOf(e);
    // an unknown or other class's Epithet (or under 40): its ranks are kept as stored and count for nothing
    if (!c) return;
    let trackSpent = 0;
    for (const [id, r] of Object.entries(b.ranks)) if (nodeOf(e, id)) trackSpent += r;
    const over = trackSpent + callingSpent(e) > e.level * (R.pointsPerLevel || 1);
    if (over || !epLegal(e, b.callingRanks)) {
      // the report's guard: points spent on the tracks in a flag-off game, or rules that changed: the Epithet's points come
      // back and the hero gets a free respec to sort the rest
      b.callingRanks = {};
      b.undo = b.undo.filter((id) => !epNode(id));
      b.freeRespec = true; b.freeRespecWhy = b.freeRespecWhy || 'calling';
    }
  }
  function epWhyNot(e, id) {
    if (!CL) return 'off';
    const n = epNode(id), c = C.data.callingOf(e);
    if (!n || n.cls !== e.cls) return 'unknown';
    if (!c || n.calling !== c.id) return 'calling';
    const r = (e.build.callingRanks || {})[id] || 0;
    if (r >= n.maxRanks) return 'max';
    const pts = points(e);
    if (pts.free <= 0) return 'points';
    if (pts.calling.spent >= pts.calling.cap) return 'epithet';
    if (pts.calling.spent < epTierNeed(n.tier)) return 'tier';
    return '';
  }
  function epUndo(e, id) {
    if (e.inCombat) return fail(e, null, 'combat');
    const b = e.build;
    if (!((b.callingRanks || {})[id] > 0)) return fail(e, null, 'empty');
    const next = { ...b.callingRanks, [id]: b.callingRanks[id] - 1 };
    if (!next[id]) delete next[id];
    if (!epLegal(e, next)) return fail(e, id, 'dependency');
    b.undo.pop();
    b.callingRanks = next;
    changed(e);
    emit({ type: 'b2_talent', id: e.id, node: id, ranks: next[id] || 0, kind: 'undo', free: points(e).free });
    return true;
  }
  /** The next node on the chosen Epithet's path, while it has points (null otherwise). */
  function epSuggested(e) {
    const c = C.data.callingOf(e);
    if (!c) return null;
    const pts = points(e);
    if (pts.free <= 0 || pts.calling.spent >= pts.calling.cap) return null;
    const want = {}, have = e.build.callingRanks || {};
    for (const id of c.path) {
      want[id] = (want[id] || 0) + 1;
      if ((have[id] || 0) >= want[id]) continue;
      return epWhyNot(e, id) ? null : id;
    }
    return null;
  }
  /**
   * b2_calling { calling, npc }: choose (or change) the Epithet at the class trainer, from level 40, out of combat. The
   * first choice is free and gives one free respec; a change costs today's respec price (free while a free respec is
   * owed, which it uses) and refunds the Epithet's points. The tracks are kept either way.
   */
  function chooseCalling(e, cmd = {}) {
    if (!CL || !e.b2) return fail(e, cmd.calling || null, 'off');
    const id = cmd.calling;
    if (typeof id !== 'string' || !(CL.byClass[e.cls] || []).includes(id)) return fail(e, id || null, 'unknown');
    if (e.level < CL.level) return fail(e, id, 'level');
    if (e.inCombat) return fail(e, id, 'combat');
    if (!trainerNear(e, cmd.npc)) return fail(e, id, 'range');
    const b = e.build;
    const was = C.data.callingOf(e) ? b.calling : null;
    if (was === id) return fail(e, id, 'same');
    const first = !b.callingTaken;
    let cost = 0, usedFree = false;
    if (!first) {
      const rc = respecCost(e);
      if (rc.where === 'free') usedFree = true;
      else if (rc.where === 'trainer') cost = rc.cost;
      if ((e.gold || 0) < cost) return fail(e, id, 'gold');
      if (cost) { e.gold = (e.gold || 0) - cost; b.respecs = (b.respecs || 0) + 1; }
      if (usedFree) b.freeRespec = false;
    }
    b.calling = id;
    b.callingRanks = {};
    b.undo = b.undo.filter((x) => !epNode(x));
    if (first) { b.callingTaken = true; b.freeRespec = true; b.freeRespecWhy = 'calling'; }
    changed(e);
    emit({ type: 'b2_calling', id: e.id, calling: id, was, cost, first, gold: e.gold || 0, free: points(e).free });
    return true;
  }
  /** The HUD's view (null with the flag off): the class's Epithets, the chosen one, its ranks and points, and the rules. */
  function callingView(e) {
    if (!CL || !e.b2) return null;
    const c = C.data.callingOf(e), pts = points(e), b = e.build;
    const ranks = {}, why = {};
    for (const cid of CL.byClass[e.cls] || []) for (const id of CL.byId[cid].nodes) { ranks[id] = c && c.id === cid ? ((b.callingRanks || {})[id] || 0) : 0; why[id] = epWhyNot(e, id); }
    const rc = respecCost(e);
    return { level: CL.level, pointsFrom: CL.pointsFrom, options: [...(CL.byClass[e.cls] || [])], chosen: c ? c.id : null, taken: !!b.callingTaken,
      open: e.level >= CL.level, spent: pts.calling.spent, cap: pts.calling.cap, free: pts.free, ranks, why, suggested: epSuggested(e),
      trainerNear: !!trainerNear(e), changeCost: b.callingTaken ? (rc.where === 'trainer' ? rc.cost : 0) : 0, inCombat: !!e.inCombat };
  }

  /** The save view (world.saveFields). */
  const saveOf = (e) => clone(e.build || emptyBuild());

  return { enabledFor, attach, points, legal, whyNot, learn, undo, respec, respecCost, atLantern, picksOpen, pick, trainOffer, buyBack,
    suggested, spendSuggested, setLeaning, setAuto, autoSpend, onLevel, onKill, keystoneSlots, saveOf, leaningOf, syncGrants, sigOpen, setLink, linkView, chooseCalling, callingView, callingLegal: epLegal };
}
