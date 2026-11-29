// Boss fights that need the party (wave 10 dbosses BUILD; data and every word in src/data/boss_fights.js; brief
// D:/LQOnline/wave10/dbosses/BRIEF.md). Pure: no clock, no Math.random, the world's own ticks; target picks go round the
// heroes by id (no rng draw, so a copy's other rolls are unchanged).
//
//   const BM = createBossMech(X)   X = { state, content, emit, get, combat(), summon(m, spec, b), dun(p) }
//   BM.tick(m, b)        from dungeons.js bossTick (the boss is in combat): gates, mechanics, the red slot, the Last Count
//   BM.reset(m)          from dungeons.js bossReset: every mark goes, the boss's own auras come off
//   BM.onDeath(m)        a boss died: each hero in the copy counts one clear of it (p.dungeons.clears, saved)
//   BM.view(m)           the boss frame's state for the snapshot (entity field bossFight)
//   BM.marks()           every live mark for the snapshot (snap.bossMarks), in px
//
// Mechanics (kinds): share (gold ring, split between the heroes inside), notch (violet ring that follows one hero and
// bursts on the OTHERS near them), letters (Roll Call: floor letters, one hero on each, in order), call (an interruptible
// cast in the boss's own bar), pair (two adds that must fall together), stacks (Leave Denied on the boss's target).
// A lone hero pays only in time: shares and notches have nobody else to hurt, a missed call or Roll Call heals the boss
// 5%, stacks need a second hero, paired adds come back slower. Every new phase gate guards the boss 4 s.
// The red slot: each boss's new red move is its own ground warning (a mark of kind 'red'), cast on its own timer
// beside the boss's normal moves, so it never takes a turn from them.
// cap 40 (the Sealed Stacks, src/data/sealed_stacks.js): three more kinds, data-driven like the rest.
//   pin    a line from the boss toward a hero (a ground warning); a hero caught in it is pinned (a root, 3 s, 1.5 s alone)
//          and a friend who comes to their side pulls them free
//   pools  ink pools under the heroes' feet (and its other half's); standing in one slows you and drains your resource;
//          a body of the boss that stands in a pool drinks it and mends. `split` on the fight tears the boss in two
//   read   a real, interruptible channel on one hero; if it finishes and the boss can still see that hero, a silence
//          and a modest hit (a lone hero pays the same: a time tax, never a one-shot). Break line of sight to dodge it
import { hasLos } from './los.js';

const HZ = 20;
const T = (s) => Math.round(s * HZ);
const SUB = 16;

export function createBossMech(X) {
  const { state, content, emit, get } = X;
  const R = content.bossRules;
  const FIGHTS = content.bossFights || {};
  const now = () => state.tick;
  const K = () => X.combat();
  const defOf = (m) => FIGHTS[m.template] || null;
  const fightOf = (m) => ((content.mobs || {})[m.template] || {}).fight || {};
  const px = (u) => ({ x: u.x / SUB, y: u.y / SUB });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function heroes(m) {
    const reach = R.reachPx * SUB;
    return state.ents.filter((p) => p.kind === 'player' && !p.dead && p.zone === m.zone && Math.hypot(p.x - m.x, p.y - m.y) <= reach).sort((a, b) => a.id - b.id);
  }
  function swingsTo(m, h, swings, school, ability) {
    if (!h || h.dead || swings <= 0) return;
    const raw = K().rawAmount(m, h, { mobHit: swings }, {});
    K().dealDamage(m, h, raw, { ability, school: school || 'physical', canCrit: false });
  }
  function aura(m, def) { K().applyAura(m, m, def, {}); }
  function dropAura(e, id) { const a = (e.auras || []).find((x) => x.id === id); if (a) K().removeAura(e, a, 'expire'); }
  function healPct(m, pct, ability) {
    const amt = Math.round(m.hpMax * pct);
    m.hp = Math.min(m.hpMax, m.hp + amt);
    emit({ type: 'heal', src: m.id, dst: m.id, amount: amt, ability });
  }

  function init(m, b) {
    const f = defOf(m);
    const bm = { gates: [], next: {}, marks: [], letters: null, call: null, pairs: [], bound: [], st: {}, stNext: 0, redNext: null, hardStep: 0, cycle: 0,
      everyMul: 1, hardAfter: f.hard ? f.hard.after : null, unspoken: false, usDone: false, pools: [], read: null, split: false };
    void b;
    return bm;
  }
  /** The hidden version: the boss's name-stone (a word door) is open in this copy while the boss is still untouched. */
  function checkUnspoken(m, bm, f) {
    if (bm.usDone) return;
    if (m.hp < m.hpMax) { bm.usDone = true; return; }
    const c = (state.copies || {})[m.zone];
    const ns = c && c.wd && c.wd[`ns_${m.template}`];
    if (ns && ns.open && f.unspoken) {
      bm.usDone = true;
      bm.unspoken = true; bm.everyMul = R.unspoken.every;
      if (bm.hardAfter != null) bm.hardAfter = Math.max(60, bm.hardAfter - R.hard.sooner);
      aura(m, { id: 'bf_unspoken', name: 'Unspoken', icon: 'frenzy', kind: 'buff', duration: null, mods: [{ stat: 'damageTaken', mul: 1 / R.unspoken.hp }, { stat: 'damageDone', mul: R.unspoken.dmg }] });
      emit({ type: 'boss', id: m.id, kind: 'unspoken', template: m.template, zone: m.zone, text: f.unspoken.card });
      if (f.unspoken.card) emit({ type: 'yell', id: m.id, text: f.unspoken.card });
    }
  }

  // ------------------------------------------------------------------ the mechanics
  function start(m, b, bm, mc, i, H, solo) {
    if (!H.length) return false;
    const pick = () => H[(bm.cycle++) % H.length];
    if (mc.kind === 'share') {
      const t = pick();
      bm.marks.push({ kind: 'share', mech: i, x: t.x, y: t.y, r: (mc.radius || R.share.radius) * SUB, t0: now(), t1: now() + T(R.share.delay), swings: mc.swings, solo });
      return true;
    }
    if (mc.kind === 'notch') {
      const n = solo ? 1 : Math.ceil(H.length / 2);
      for (let k = 0; k < n; k++) { const t = pick(); bm.marks.push({ kind: 'notch', mech: i, follow: t.id, x: t.x, y: t.y, r: R.notch.radius * SUB, t0: now(), t1: now() + T(R.notch.delay), swings: mc.swings }); }
      return true;
    }
    if (mc.kind === 'letters') {
      if (bm.letters) return false;
      const k = solo ? 2 : Math.max(2, Math.min(4, H.length));
      const words = (content.rollWords || {})[k] || ['ON'];
      const word = words[bm.cycle++ % words.length];
      const z = content.zones[m.zone];
      const free = (x, y) => z && (z.collision[Math.floor((y - 1) / 256)] || '')[Math.floor(x / 256)] === '.';
      const out = [];
      for (let j = 0; j < word.length; j++) {
        const a = -Math.PI / 2 + Math.PI / 4 + (j * 2 * Math.PI) / word.length;
        let spot = null;
        for (const rr of [R.letters.ring, R.letters.ring * 0.7, R.letters.ring * 0.45]) {
          const x = m.x + Math.cos(a) * rr * SUB, y = m.y + Math.sin(a) * rr * SUB;
          if (free(x, y)) { spot = { x, y }; break; }
        }
        out.push({ L: word[j], ...(spot || { x: m.x, y: m.y }), done: false });
      }
      bm.letters = { mech: i, word, list: out, t0: now(), end: now() + T(solo ? R.letters.soloWindow : R.letters.window), solo };
      emit({ type: 'boss_mech', id: m.id, kind: 'letters', word, zone: m.zone });
      return true;
    }
    if (mc.kind === 'call') {
      const ab = (content.mobAbilities || {})[mc.ability];
      if (!ab || m.cast) return false;
      if (!K().castAbility(m, ab, { target: m.id })) return false;
      bm.call = { mech: i, ability: ab.id, end: m.cast ? m.cast.endTick : now(), swings: mc.swings, school: ab.school };
      return true;
    }
    if (mc.kind === 'pin') {
      const t = pick();
      bm.marks.push({ kind: 'pin', mech: i, shape: 'line', x: m.x, y: m.y, dir: Math.atan2(t.y - m.y, t.x - m.x), r: (mc.length || 112) * SUB, w: (mc.width || 20) * SUB,
        t0: now(), t1: now() + T(mc.cast || 1.6), swings: mc.swings || 0.8, solo, hold: solo ? mc.soloHold || 1.5 : mc.hold || 3 });
      emit({ type: 'boss_mech', id: m.id, kind: 'pin', zone: m.zone });
      return true;
    }
    if (mc.kind === 'pools') {
      // alone, one pool a turn (the first body's) and fewer at once: a time tax for a lone hero, not a floor of ink
      for (const body of solo ? [m] : bodies(m, b)) {
        const t = body.ai && body.ai.target != null ? get(body.ai.target) : null;
        const at = t && !t.dead && H.includes(t) ? t : pick();
        bm.pools.push({ mech: i, x: at.x, y: at.y, r: (mc.radius || 28) * SUB, t0: now(), until: now() + T(mc.last || 40) });
      }
      while (bm.pools.length > (solo ? mc.soloMax || 3 : mc.max || 6)) bm.pools.shift();
      emit({ type: 'boss_mech', id: m.id, kind: 'pools', n: bm.pools.length, zone: m.zone });
      return true;
    }
    if (mc.kind === 'read') {
      const ab = (content.mobAbilities || {})[mc.ability];
      if (!ab || bm.read) return false;
      if (m.cast && m.cast.ability !== ab.id) K().cancelCast(m, 'boss');   // the reading comes first: it drops whatever it was casting
      const t = pick();
      if (!K().castAbility(m, ab, { target: t.id })) return false;
      bm.read = { mech: i, ability: ab.id, target: t.id, end: m.cast ? m.cast.endTick : now(), swings: solo ? mc.soloSwings ?? mc.swings : mc.swings, silence: mc.silence || 4, school: ab.school };
      emit({ type: 'boss_mech', id: m.id, kind: 'read', target: t.id, zone: m.zone });
      return true;
    }
    if (mc.kind === 'pair') {
      if (solo || !mc.gates) return true;                     // a lone hero gets no extra adds: today's are paired below
      X.summon(m, { mob: mc.mob, level: mc.level || m.level - 1, count: 2 }, b);
      return true;
    }
    return false;
  }

  function resolveMarks(m, bm, H, solo) {
    const keep = [];
    for (const mk of bm.marks) {
      if (mk.follow != null) { const c = get(mk.follow); if (c && !c.dead && c.zone === m.zone) { mk.x = c.x; mk.y = c.y; } }
      if (now() < mk.t1) { keep.push(mk); continue; }
      if (mk.kind === 'share') {
        const inside = H.filter((h) => dist(h, mk) <= mk.r);
        if (!solo && H.length > 1) {
          const total = mk.swings * H.length;
          if (inside.length) for (const h of inside) swingsTo(m, h, total / inside.length, 'physical', 'bf_share');
          else for (const h of H) swingsTo(m, h, mk.swings * 2, 'physical', 'bf_share');
        }
        emit({ type: 'boss_mech', id: m.id, kind: 'share', inside: inside.length, of: H.length, zone: m.zone });
      } else if (mk.kind === 'notch') {
        const c = get(mk.follow);
        for (const h of H) if (h !== c && dist(h, mk) <= mk.r) swingsTo(m, h, mk.swings, 'shadow', 'bf_notch');
        emit({ type: 'boss_mech', id: m.id, kind: 'notch', zone: m.zone });
      } else if (mk.kind === 'red') {
        if (!m.dead) for (const h of H) if (inRed(mk, h)) swingsTo(m, h, mk.hit, mk.school, mk.ability);
      } else if (mk.kind === 'pin') {
        if (!m.dead) for (const h of H) if (inRed(mk, h)) {
          swingsTo(m, h, mk.swings, 'physical', 'bf_reshelve');
          K().applyAura(m, h, { id: 'bf_pinned', name: 'Pinned to the Shelf', icon: 'frenzy', kind: 'debuff', duration: mk.hold, flags: ['root'], mods: [] }, {});
          keep.push({ kind: 'pinned', follow: h.id, x: h.x, y: h.y, r: 24 * SUB, t0: now(), t1: now() + T(mk.hold) });
          emit({ type: 'boss_mech', id: m.id, kind: 'pinned', hero: h.id, zone: m.zone });
        }
      }
    }
    bm.marks = keep;
  }
  function inRed(mk, u) {
    if (mk.shape === 'circle') return dist(u, mk) <= mk.r;
    const dx = u.x - mk.x, dy = u.y - mk.y, cs = Math.cos(mk.dir), sn = Math.sin(mk.dir);
    const along = dx * cs + dy * sn, across = -dx * sn + dy * cs;
    if (mk.shape === 'line') return along >= 0 && along <= mk.r && Math.abs(across) <= mk.w / 2;
    return Math.hypot(dx, dy) <= mk.r && along >= Math.hypot(dx, dy) * Math.cos((mk.angle / 2) * Math.PI / 180) - 1e-6;
  }

  /** The boss and its other halves (a `split` fight): every body that drinks from the pools. */
  function bodies(m, b) {
    const f = defOf(m), sp = f && f.split;
    const out = [m];
    if (sp && b) for (const id of b.adds || []) { const a = get(id); if (a && !a.dead && a.template === sp.mob) out.push(a); }
    return out;
  }
  function tickPinned(m, bm, H) {
    bm.marks = bm.marks.filter((mk) => {
      if (mk.kind !== 'pinned') return true;
      const h = get(mk.follow);
      if (!h || h.dead || !(h.auras || []).some((a) => a.id === 'bf_pinned')) return false;
      const friend = H.find((o) => o !== h && dist(o, h) <= mk.r);
      if (!friend) return true;
      dropAura(h, 'bf_pinned');
      emit({ type: 'boss_mech', id: m.id, kind: 'freed', hero: h.id, by: friend.id, zone: m.zone });
      return false;
    });
  }
  function tickPools(m, b, bm, f, H) {
    if (!bm.pools.length) return;
    bm.pools = bm.pools.filter((pl) => now() < pl.until);
    if (now() % 10) return;
    const mc = (f.mechs || []).find((x) => x.kind === 'pools') || {};
    for (const h of H) {
      if (!bm.pools.some((pl) => dist(h, pl) <= pl.r)) continue;
      dropAura(h, 'bf_soaked');
      K().applyAura(m, h, { id: 'bf_soaked', name: 'Soaked', icon: 'frenzy', kind: 'debuff', duration: 1, flags: ['slow'], mods: [{ stat: 'speed', mul: mc.slow || 0.6 }] }, {});
      if (h.res && h.res.max) h.res.cur = Math.max(0, h.res.cur - h.res.max * (mc.drain || 0.05));
    }
    for (const body of bodies(m, b)) {
      if (body.drankAt != null && now() - body.drankAt < T(mc.drinkEvery || 6)) continue;   // one drink in 6 s a body
      const k = bm.pools.findIndex((pl) => dist(body, pl) <= pl.r * 0.8);
      if (k < 0) continue;
      bm.pools.splice(k, 1);
      body.drankAt = now();
      // s2polish 2026-11-29: after the tear the first body keeps its full hpMax on a third of the health, so a drink of its
      // hpMax mended three times what the other half's did (party fights ran 75 to 196 s); both now drink a share of a third
      const share = body === m && bm.split && bm.third ? bm.third / Math.max(1, m.hpMax) : 1;
      healPct(body, (mc.drink || 0.04) * share, 'bf_drink_pool');
      emit({ type: 'boss_mech', id: m.id, kind: 'drink', body: body.id, zone: m.zone });
    }
  }
  function tickRead(m, bm, H) {
    const r = bm.read;
    if (!r) return;
    if (m.cast && m.cast.ability === r.ability) return;
    bm.read = null;
    if (now() < r.end) { emit({ type: 'boss_mech', id: m.id, kind: 'read_broken', zone: m.zone }); return; }
    const t = get(r.target);
    if (!t || t.dead || !H.includes(t)) return;
    if (!hasLos(content.zones[m.zone], m, t)) { emit({ type: 'boss_mech', id: m.id, kind: 'read_hidden', hero: t.id, zone: m.zone }); return; }
    swingsTo(m, t, r.swings, r.school, r.ability);
    K().applyAura(m, t, { id: 'bf_read', name: 'Read Out', icon: 'frenzy', kind: 'debuff', duration: r.silence, flags: ['silence'], mods: [] }, {});
    emit({ type: 'boss_mech', id: m.id, kind: 'read_landed', hero: t.id, zone: m.zone });
  }
  function tickSplit(m, b, bm, f) {
    const sp = f.split;
    if (!sp || bm.split || m.hp / m.hpMax > sp.at) return;
    bm.split = true;
    const third = Math.round(m.hpMax * (sp.share || 1 / 3));
    bm.third = third;
    if (m.hp > third) m.hp = third;
    // the two halves hit as hard as one Blotter did, between them (each a share of its damage)
    if (sp.dmg) aura(m, { id: 'bf_torn', name: 'Torn in Two', icon: 'frenzy', kind: 'debuff', duration: null, mods: [{ stat: 'damageDone', mul: sp.dmg }] });
    const before = (b.adds || []).length;
    X.summon(m, { mob: sp.mob, level: m.level, count: 1 }, b);
    const a = get((b.adds || [])[before]);
    // the other half: a third of the boss's health, whatever the place's light add tuning says
    if (a && a.spawn) { const k = third / Math.max(1, a.hpMax); a.spawn.tune = { ...(a.spawn.tune || {}), hp: ((a.spawn.tune && a.spawn.tune.hp) || 1) * k }; if (X.recalc) X.recalc(a); a.hpMax = third; a.hp = third; }
    if (sp.yell) emit({ type: 'yell', id: m.id, text: sp.yell });
    emit({ type: 'boss_mech', id: m.id, kind: 'split', half: a ? a.id : null, zone: m.zone });
  }

  function tickLetters(m, b, bm, H) {
    const L = bm.letters;
    if (!L) return;
    const next = L.list.find((x) => !x.done);
    if (next && H.some((h) => dist(h, next) <= R.letters.radius * SUB)) {
      next.done = true;
      emit({ type: 'boss_mech', id: m.id, kind: 'letter', letter: next.L, zone: m.zone });
    }
    if (L.list.every((x) => x.done)) { bm.letters = null; emit({ type: 'boss_mech', id: m.id, kind: 'letters_done', zone: m.zone }); return; }
    if (now() < L.end) return;
    // missed: the boss heals; with friends, one of its adds joins too
    bm.letters = null;
    healPct(m, defOf(m).missHeal ?? R.miss.heal, 'bf_miscount');
    if (!L.solo) { const ph = (fightOf(m).phases || []).find((p) => p.summon); if (ph) X.summon(m, { ...ph.summon, count: 1 }, b); }
    emit({ type: 'boss_mech', id: m.id, kind: 'miscount', zone: m.zone });
  }
  function tickCall(m, bm, H, solo) {
    const c = bm.call;
    if (!c) return;
    if (m.cast && m.cast.ability === c.ability) return;
    bm.call = null;
    if (now() < c.end) { emit({ type: 'boss_mech', id: m.id, kind: 'call_broken', ability: c.ability, zone: m.zone }); return; }
    if (solo || H.length <= 1) healPct(m, defOf(m).missHeal ?? R.miss.heal, c.ability);
    else for (const h of H) swingsTo(m, h, c.swings, c.school, c.ability);
    emit({ type: 'boss_mech', id: m.id, kind: 'call_landed', ability: c.ability, zone: m.zone });
  }
  function tickPairs(m, b, bm, f, H, solo) {
    const mc = (f.mechs || []).find((x) => x.kind === 'pair');
    if (!mc) return;
    const free = (b.adds || []).filter((id) => { const a = get(id); return a && !a.dead && a.template === mc.mob && !bm.bound.includes(id); });
    while (free.length >= 2) { const ids = free.splice(0, 2); bm.bound.push(...ids); bm.pairs.push({ ids, deadAt: {}, mob: mc.mob }); }
    const win = T(solo ? f.pairSoloWindow || R.pair.soloWindow : R.pair.window);
    bm.pairs = bm.pairs.filter((pr) => {
      for (const id of pr.ids) { const a = get(id); if ((!a || a.dead) && pr.deadAt[id] == null) pr.deadAt[id] = now(); }
      const dead = pr.ids.filter((id) => pr.deadAt[id] != null);
      if (dead.length === 2) { emit({ type: 'boss_mech', id: m.id, kind: 'pair_down', zone: m.zone }); return false; }
      if (dead.length === 1 && now() - pr.deadAt[dead[0]] > win) {
        const before = (b.adds || []).length;
        X.summon(m, { mob: pr.mob, level: Math.max(1, m.level - 1), count: 1 }, b);
        const nid = (b.adds || [])[before];
        const a = nid != null ? get(nid) : null;
        if (a) { a.hp = Math.max(1, Math.round(a.hpMax * R.pair.reviveHp)); pr.ids = pr.ids.map((x) => (x === dead[0] ? nid : x)); bm.bound.push(nid); delete pr.deadAt[dead[0]]; }
        emit({ type: 'boss_mech', id: m.id, kind: 'pair_back', zone: m.zone });
      }
      return true;
    });
  }
  function tickStacks(m, bm, f, H, solo) {
    if (!(f.mechs || []).some((x) => x.kind === 'stacks') || solo || H.length < 2) return;
    if (now() < bm.stNext) return;
    bm.stNext = now() + T(R.stacks.every);
    const t = m.ai && m.ai.target != null ? get(m.ai.target) : null;
    if (!t || t.kind !== 'player' || t.dead) return;
    const s = bm.st[t.id] && bm.st[t.id].until > now() ? bm.st[t.id] : { n: 0 };
    s.n = Math.min(R.stacks.max, s.n + 1); s.until = now() + T(R.stacks.dur); bm.st[t.id] = s;
    dropAura(t, 'bf_leave_denied');
    K().applyAura(m, t, { id: 'bf_leave_denied', name: `Leave Denied x${s.n}`, icon: 'frenzy', kind: 'debuff', duration: R.stacks.dur, mods: [{ stat: 'damageTaken', mul: 1 + R.stacks.add * s.n }] }, {});
  }
  function tickRed(m, bm, f, H) {
    if (!f.red) return;
    const ab = (content.mobAbilities || {})[f.red.id];
    if (!ab) return;
    if (bm.redNext == null) { bm.redNext = now() + T(Math.min(8, f.red.every * 0.6)); return; }
    if (now() < bm.redNext || bm.marks.some((x) => x.kind === 'red') || K().cannotAct(m)) return;
    const t = m.ai && m.ai.target != null ? get(m.ai.target) : null;
    if (!t || t.dead || !H.includes(t)) return;
    // cap 35 (the Wheel-Keeper, src/data/weir_works.js): `faster` shortens the cadence under a health line; `soloHit` is the
    // hit a lone hero takes instead (a time tax, never a one-shot). Neither is set on the thirteen: their slot is unchanged.
    const fast = f.red.faster && m.hp / m.hpMax <= f.red.faster.below;
    bm.redNext = now() + T((fast ? f.red.faster.every : f.red.every) * bm.everyMul);
    const a = ab.area, circle = a.shape === 'circle';
    const hit = f.red.soloHit != null && H.length <= 1 ? f.red.soloHit : ab.mobHit;
    bm.marks.push({ kind: 'red', ability: ab.id, shape: a.shape, school: ab.school, hit,
      x: circle ? t.x : m.x, y: circle ? t.y : m.y, dir: Math.atan2(t.y - m.y, t.x - m.x), r: a.radius * SUB, w: (a.width || 16) * SUB, angle: a.angle || 90,
      t0: now(), t1: now() + T(ab.castTime) });
    emit({ type: 'boss_red', id: m.id, ability: ab.id, zone: m.zone });
  }
  function tickHard(m, b, bm, f) {
    if (bm.hardAfter == null) return;
    const since = now() - b.t0 - T(bm.hardAfter);
    if (since < 0) return;
    const step = 1 + Math.floor(since / T(R.hard.stepSec));
    if (step <= bm.hardStep) return;
    if (!bm.hardStep) { if (f.hard.yell) emit({ type: 'yell', id: m.id, text: f.hard.yell }); emit({ type: 'boss', id: m.id, kind: 'enrage', template: m.template, zone: m.zone }); }
    bm.hardStep = step;
    dropAura(m, 'bf_last_count');
    aura(m, { id: 'bf_last_count', name: f.hard.name, icon: 'frenzy', kind: 'buff', duration: null, mods: [{ stat: 'damageDone', mul: R.hard.mul ** step }] });
  }

  function tick(m, b) {
    const f = defOf(m);
    if (!f || m.dead || !b) return;
    const bm = m.ai.bm || (m.ai.bm = init(m, b));
    checkUnspoken(m, bm, f);
    const H = heroes(m), solo = H.length <= 1, hp = m.hp / m.hpMax;
    // the new gates: guard 4 s, start their mechanics, and (Unspoken) one of today's adds joins at each
    f.gates.forEach((g, i) => {
      if (bm.gates.includes(i) || hp > g.at) return;
      bm.gates.push(i);
      // the guard is the time spent on the gate's mechanic; the Barrow (the classroom) spares a lone hero it
      if (!solo || f.soloGuard !== false) aura(m, { id: 'bf_guard', name: 'Guarded', icon: 'shield', kind: 'buff', duration: f.guardSec || R.guardSec, mods: [{ stat: 'damageTaken', mul: R.guardMul }] });
      if (bm.unspoken) { const ph = (fightOf(m).phases || []).find((p) => p.summon); if (ph) X.summon(m, { ...ph.summon, count: 1 }, b); }
    });
    (f.mechs || []).forEach((mc, i) => {
      if (mc.gates) {
        for (const at of mc.gates) { const k = `g${i}:${at}`; if (!bm.next[k] && hp <= at) { bm.next[k] = 1; start(m, b, bm, mc, i, H, solo); } }
        return;
      }
      if (mc.every == null || (mc.from != null && hp > mc.from)) return;
      if (bm.next[i] == null) { bm.next[i] = now() + T(mc.every * bm.everyMul * 0.5); return; }
      if (now() < bm.next[i]) return;
      const every = mc.faster && hp <= mc.faster.below ? mc.faster.every : mc.every;   // cap 40: the Underreader reads faster under half
      bm.next[i] = now() + (start(m, b, bm, mc, i, H, solo) ? T(every * bm.everyMul) : T(2));
    });
    tickPinned(m, bm, H);
    resolveMarks(m, bm, H, solo);
    tickPools(m, b, bm, f, H);
    tickRead(m, bm, H);
    tickSplit(m, b, bm, f);
    tickLetters(m, b, bm, H);
    tickCall(m, bm, H, solo);
    tickPairs(m, b, bm, f, H, solo);
    tickStacks(m, bm, f, H, solo);
    tickRed(m, bm, f, H);
    tickHard(m, b, bm, f);
  }

  function reset(m) {
    if (!m.ai || !m.ai.bm) return;
    for (const id of ['bf_guard', 'bf_last_count', 'bf_unspoken', 'bf_torn']) dropAura(m, id);
    for (const mk of m.ai.bm.marks || []) if (mk.kind === 'pinned') { const p = get(mk.follow); if (p) dropAura(p, 'bf_pinned'); }
    for (const pid of Object.keys(m.ai.bm.st || {})) { const p = get(Number(pid)); if (p) dropAura(p, 'bf_leave_denied'); }
    m.ai.bm = null;
  }
  function onDeath(m) {
    if (!defOf(m) || m.bfCleared) return;          // once per boss (onKill runs for each hero who shares the kill)
    m.bfCleared = true;
    for (const p of state.ents) {
      if (p.kind !== 'player' || p.zone !== m.zone) continue;
      const d = X.dun(p);
      d.clears = d.clears || {};
      d.clears[m.template] = (d.clears[m.template] || 0) + 1;
    }
  }

  // ------------------------------------------------------------------ the snapshot
  function view(m) {
    const bm = m.ai && m.ai.bm, b = m.ai && m.ai.boss, f = defOf(m);
    if (!bm || !b || !f || m.dead) return null;
    const ph = fightOf(m).phases || [];
    const crossed = ph.map((p, i) => (b.phases.includes(i) ? p : null)).filter(Boolean);
    let name = f.first;
    for (const p of crossed) if (p.name) name = p.name;
    const fz = fightOf(m).frenzy;
    const H = heroes(m);
    let call = null;
    const mc = (i) => (f.mechs || [])[i] || {};
    if (bm.letters) {
      const L = bm.letters, done = L.list.filter((x) => x.done).length, nx = L.list.find((x) => !x.done);
      call = { kind: 'letter', title: `${mc(L.mech).title}: ${L.word.split('').join(' ')}`, line: `${mc(L.mech).line}. ${done} of ${L.list.length} answered.${nx ? ` Next: ${nx.L}` : ''}` };
    } else if (bm.call) call = { kind: 'red', title: mc(bm.call.mech).title, line: mc(bm.call.mech).line };
    else if (bm.read) { const t = get(bm.read.target); call = { kind: 'red', title: mc(bm.read.mech).title, line: `${mc(bm.read.mech).line}${t && t.name ? `. Reading: ${t.name}` : ''}` }; }
    else if (bm.marks.some((x) => x.kind === 'pin' || x.kind === 'pinned')) { const mk = bm.marks.find((x) => x.kind === 'pin') || bm.marks.find((x) => x.kind === 'pinned'); const d = (f.mechs || []).find((x) => x.kind === 'pin') || {}; call = { kind: mk.kind === 'pin' ? 'red' : 'mark', title: d.title || 'RESHELVE', line: d.line || 'Step off the line; free a pinned friend' }; }
    else {
      const mk = bm.marks.find((x) => x.kind === 'share') || bm.marks.find((x) => x.kind === 'notch');
      if (mk && mk.kind === 'share') call = { kind: 'share', title: mc(mk.mech).title, line: `${mc(mk.mech).line}. ${H.filter((h) => dist(h, mk) <= mk.r).length} of ${H.length} inside` };
      else if (mk) call = { kind: 'mark', title: mc(mk.mech).title, line: mc(mk.mech).line };
      else if (bm.pairs.length) { const p = (f.mechs || []).find((x) => x.kind === 'pair'); call = { kind: 'tether', title: p.title, line: p.line }; }
    }
    const left = (at) => Math.max(0, Math.round((at - now()) / HZ));
    return {
      phase: crossed.length + 1, of: ph.length + 1, phaseName: name, gates: ph.map((p) => p.at),
      frenzyIn: fz ? left(b.t0 + T(fz.after)) : null, hardIn: bm.hardAfter != null ? left(b.t0 + T(bm.hardAfter)) : null,
      hardName: f.hard ? f.hard.name : null, unspoken: bm.unspoken, call,
    };
  }
  function marks() {
    const out = [];
    for (const m of state.ents) {
      const bm = m.kind === 'mob' && !m.dead && m.ai && m.ai.bm;
      if (!bm) continue;
      const H = heroes(m);
      for (const mk of bm.marks) {
        const k = Math.max(0, Math.min(1, (now() - mk.t0) / Math.max(1, mk.t1 - mk.t0)));
        const o = { zone: m.zone, boss: m.id, kind: mk.kind === 'notch' || mk.kind === 'pinned' ? 'mark' : mk.kind === 'pin' ? 'red' : mk.kind, x: mk.x / SUB, y: mk.y / SUB, r: mk.r / SUB, k };
        if (mk.kind === 'pin') Object.assign(o, { shape: 'line', dir: mk.dir, w: mk.w / SUB, ability: 'bf_reshelve' });
        if (mk.kind === 'share') { o.n = H.filter((h) => dist(h, mk) <= mk.r).length; o.of = H.length; }
        if (mk.kind === 'red') Object.assign(o, { shape: mk.shape, dir: mk.dir, w: mk.w / SUB, angle: mk.angle, ability: mk.ability });
        out.push(o);
      }
      for (const pl of bm.pools || []) out.push({ zone: m.zone, boss: m.id, kind: 'ink', x: pl.x / SUB, y: pl.y / SUB, r: pl.r / SUB, k: 1 });
      if (bm.letters) {
        const nx = bm.letters.list.find((x) => !x.done);
        for (const L of bm.letters.list) out.push({ zone: m.zone, boss: m.id, kind: 'letter', x: L.x / SUB, y: L.y / SUB, r: R.letters.radius, letter: L.L, done: L.done, next: L === nx });
      }
      for (const pr of bm.pairs) {
        const [a, c] = pr.ids.map((id) => get(id));
        if (a && c && !a.dead && !c.dead) out.push({ zone: m.zone, boss: m.id, kind: 'tether', ...px(a), to: px(c) });
      }
    }
    return out;
  }

  return { tick, reset, onDeath, view, marks };
}
