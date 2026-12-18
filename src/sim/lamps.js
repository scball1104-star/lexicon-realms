// The lamp rule (cap 45, stage 3, Lampfall; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 1.3, decision 2, Scott's
// default) and the Lampblack Mine's lamp fight (section 2, decision 11). Deterministic: every rule reads state.tick and
// the zone's own data, never a clock or Math.random; the shared state lives in state.lamps, so a saved world restores it.
//
//   lampAt(rec, lamp, tick, R) -> { lit, k, left, gutter }   one lamp's light at a tick (k: the ring's share of its radius)
//   const LP = createLamps(X)     X = { state, content, emit, get, add, tileToSub, ai(), combat(), quests(), bagAdd, spawnMob }
//   LP.tick()                     once a step, after the entities
//   LP.sense(m, p, r)             ai.js aggroRadius: -1 when a plain foe cannot notice a hero (inside a lit ring); in the dark r x 1.5
//   LP.shutFor(m)                 world.js moveEntity: the cells a plain foe may not step into (the lit rings), or null
//   LP.interact(p, t)             world.js interact: a hero relights a dark (or guttering) lamp, a 2 s cast like a gather node
//   LP.view(zid)                  the snapshot's lamps for one zone: { lamps: { id: k }, snuff: [...], cages: [...] }
//   LP.saveOf(p) / LP.restore(p, spec)   the save field `lamps` ({ zone: { id: seconds of hold left } }), missing = none
//
// The rule (zone.lamps [{ id, x, y, r, hub, start }], content.lampRules):
//   - A lit lamp holds a ring of radius r tiles. A plain foe (not an elite, a boss, or a `lampProof` foe such as the
//     Unlisted) does not notice a hero standing inside a lit ring, never steps into one (the ring's cells are shut to it,
//     the word-door way), and a plain foe whose target stands in a ring it cannot reach leashes after `rimLeash` seconds at
//     the rim. A foe already at your side (within `followPx`) still follows you in and hits you there: a breather, not
//     god mode. A foe caught in a ring as it lights may walk out of it.
//   - In the dark (a hero outside every lit ring) every foe sees `dark` times as far.
//   - A hero relights a lamp (interact, `relight` seconds, broken by moving or a hit). It holds `hold` seconds, then gutters
//     over `gutter` seconds (the ring shrinks to nothing). A friend's relight is everyone's: the state is per zone.
//     Hub lamps never gutter. A lamp that is lit and not guttering cannot be used (its object is hidden).
//   - A foe with `snuffs` (the Unlisted) puts out a lit lamp it passes within `snuffReach` tiles, once the lamp has burned
//     `snuffGrace` seconds. A foe with `snuffRadius` (the Snuffer) puts out every lamp that near when it starts a fight and
//     every `snuffEvery` seconds of it. An npc with `relights` (Ysolde, the escort) relights the lamps she walks past.
// The Wick-Eater (content.lampBosses { template: { cage, drinkEvery, mend, light, snuff } }), in a mine copy:
//   - four cages of stolen lamps (stationary passive foes, template `cage`) light the chamber's corners. Every drinkEvery
//     seconds of the fight the boss drinks one lit cage: that corner goes dark and it mends `mend` of its health. Breaking
//     a cage frees its lamps: that corner is lit for good and cannot be drunk.
//   - snuff: every `snuff.every` seconds a slow-growing ring of dark under one hero (by id, in turn). Standing within
//     `light` tiles of a lit corner clears it. Until then a small hit each second; at `snuff.burst` seconds it bursts (a
//     lone hero takes a lighter burst: a time tax, never a one-shot). The boss's reset un-drinks every cage.
//   - a foe with `split` (the soot-blots) breaks into `split.count` of `split.mob` when it dies, once.
// Events: lamp { zone, lamp, what: 'lit' | 'gutter' | 'out' | 'snuffed', by }, quest_hook lines, boss_mech { kind:
// 'drink' | 'snuff' }, cast_start / cast_stop { ability: 'lamp_relight' }, damage { ability: 'lb_snuff' }.
import { TILE } from './constants.js';
import { entsOfKind } from './entcache.js';

const HZ = 20;
const PARKED = 1e9;                 // a lit lamp's object: hidden, never woken by the quest system's node clock
export const RELIGHT = 'lamp_relight';
export const LAMP_DEFAULTS = Object.freeze({ hold: 300, gutter: 30, relight: 2, dark: 1.5, snuffReach: 1.8, snuffGrace: 45, rimLeash: 3, followPx: 44, startStagger: 37 });

/** One lamp's light at a tick. rec: { until } (the hold ends at `until`, then it gutters) or nothing (dark). */
export function lampAt(rec, lamp, tick, R = LAMP_DEFAULTS) {
  if (lamp && lamp.hub) return { lit: true, k: 1, left: Infinity, gutter: false };
  if (!rec || rec.until == null) return { lit: false, k: 0, left: 0, gutter: false };
  if (tick < rec.until) return { lit: true, k: 1, left: (rec.until - tick) / HZ + R.gutter, gutter: false };
  const g = R.gutter * HZ;
  if (tick < rec.until + g) { const k = 1 - (tick - rec.until) / g; return { lit: true, k, left: (rec.until + g - tick) / HZ, gutter: true }; }
  return { lit: false, k: 0, left: 0, gutter: false };
}

const cellOf = (e) => [Math.floor(e.x / TILE), Math.floor((e.y - 1) / TILE)];
const tileDist = (e, x, y) => Math.hypot(e.x / TILE - (x + 0.5), (e.y - 1) / TILE - (y + 0.5));

export function createLamps(X) {
  const { state, content, emit, get } = X;
  const R = { ...LAMP_DEFAULTS, ...(content.lampRules || {}) };
  const BOSSES = content.lampBosses || {};
  const zones = Object.values(content.zones || {}).filter((z) => z && Array.isArray(z.lamps) && z.lamps.length);
  const byZone = Object.fromEntries(zones.map((z) => [z.id, z]));
  const now = () => state.tick;
  const mobDef = (m) => (content.mobs || {})[m.template] || {};
  const npcDef = (n) => (content.npcs || {})[n.template] || {};
  const anyBoss = Object.keys(BOSSES).length > 0;
  const splitters = new Set(Object.entries(content.mobs || {}).filter(([, m]) => m && m.split).map(([id]) => id));
  if (!zones.length && !anyBoss && !splitters.size) return { tick() {}, sense: (m, p, r) => r, shutFor: () => null, interact: () => false, view: () => null, saveOf: () => ({}), restore() {}, lampAt };

  state.lamps = state.lamps || {};
  const recs = (zid) => (state.lamps[zid] = state.lamps[zid] || {});
  // each lamp's ring cells (full radius), and its object (the interact target)
  const cells = new Map();          // lamp id -> [[x, y, d]]
  const lampOf = new Map();         // lamp id -> { zone, lamp }
  const objs = new Map();           // lamp id -> object entity
  for (const z of zones) for (const l of z.lamps) {
    const out = [];
    for (let y = Math.floor(l.y - l.r); y <= Math.ceil(l.y + l.r); y++) for (let x = Math.floor(l.x - l.r); x <= Math.ceil(l.x + l.r); x++) {
      const d = Math.hypot(x - l.x, y - l.y);
      if (d <= l.r && x >= 0 && y >= 0 && x < z.w && y < z.h) out.push([x, y, d]);
    }
    cells.set(l.id, out);
    lampOf.set(l.id, { zone: z.id, lamp: l });
  }
  // a new world: the lamps that start lit are lit, their holds staggered so they do not all gutter at once
  for (const z of zones) {
    const rs = recs(z.id);
    z.lamps.forEach((l, i) => { if (!l.hub && rs[l.id] == null && l.start === 'lit') rs[l.id] = { until: now() + Math.round((R.hold - ((i * R.startStagger) % 150)) * HZ), at: now(), by: null }; });
  }
  const stateOf = (zid, l) => lampAt(recs(zid)[l.id], l, now(), R);

  // ---------------------------------------------------------------- the objects (one per lamp that can go out)
  function spawnObjects() {
    // a restored world (a saved or handed-off state, a replay) already holds them: adopt those, never add a second set
    for (const o of entsOfKind(state.ents, 'object')) if (o.node && o.node.lamp && lampOf.has(o.node.lamp)) objs.set(o.node.lamp, o);
    for (const z of zones) for (const l of z.lamps) {
      if (l.hub || objs.has(l.id)) continue;
      // the object (what a hero uses) stands on the walkable cell beside the cairn, never inside its solid cell
      const free = (cx, cy) => z.collision[cy] && z.collision[cy][cx] === '.';
      const [ox, oy] = [[0, 1], [-1, 0], [1, 0], [0, -1], [-1, 1], [1, 1], [-1, -1], [1, -1]].map(([dx, dy]) => [l.x + dx, l.y + dy]).find(([cx, cy]) => free(cx, cy)) || [l.x, l.y];
      const [x, y] = X.tileToSub(ox, oy);
      const o = X.add({
        id: state.nextId++, kind: 'object', zone: z.id, x, y, dir: 'down', moving: false, name: 'Lamp Cairn', level: 1, faction: 'neutral',
        sprite: 'lf_lamp', template: l.id, hp: 1, hpMax: 1, res: null, target: null, cast: null, auras: [], cd: {}, gcdUntil: 0,
        dead: true, node: { item: null, respawn: 0, channel: R.relight, perPlayer: false, readyAt: PARKED, lamp: l.id },
      });
      objs.set(l.id, o);
    }
    syncObjects(true);
  }
  // a lamp's object is out (usable, its glow shows) while the lamp is dark or guttering
  function syncObjects(quiet = false) {
    for (const [id, o] of objs) {
      const { zone, lamp } = lampOf.get(id);
      const s = stateOf(zone, lamp);
      const usable = !s.lit || s.gutter;
      if (usable && o.dead) { o.dead = false; if (!quiet) emit({ type: 'spawn', id: o.id, template: o.template, zone: o.zone, kind: 'object' }); }
      else if (!usable && !o.dead) { o.dead = true; if (!quiet) emit({ type: 'despawn', id: o.id, template: o.template, zone: o.zone }); }
    }
  }

  // ---------------------------------------------------------------- light and the rings
  const ringCache = new Map();      // zid -> { tick, list: [{ lamp, rr }], set }
  function rings(zid) {
    const z = byZone[zid];
    if (!z) return null;
    const hit = ringCache.get(zid);
    if (hit && hit.tick === now()) return hit;
    const list = [];
    const set = new Set();
    for (const l of z.lamps) {
      const s = stateOf(zid, l);
      if (!s.lit) continue;
      const rr = l.r * s.k;
      list.push({ lamp: l, rr });
      for (const [x, y, d] of cells.get(l.id)) if (d <= rr) set.add(x + y * 4096);
    }
    const out = { tick: now(), list, set };
    ringCache.set(zid, out);
    return out;
  }
  /** Is this unit inside a lit ring (and which)? */
  // (by the unit's feet cell, the same cells the ring shuts: a foe at the rim is outside it)
  function ringAt(u) {
    const rg = rings(u.zone);
    if (!rg) return null;
    const [cx, cy] = cellOf(u);
    for (const r of rg.list) if (Math.hypot(cx - r.lamp.x, cy - r.lamp.y) <= r.rr) return r;
    return null;
  }
  const exempt = (m) => { const t = mobDef(m); return !!(t.elite || t.boss || t.lampProof || (m.mob && m.mob.elite)); };

  function sense(m, p, r) {
    if (!byZone[m.zone] || p.zone !== m.zone) return r;
    const inRing = ringAt(p);
    if (inRing && !exempt(m)) return -1;
    return inRing ? r : r * R.dark;
  }

  function shutFor(m) {
    if (!byZone[m.zone] || exempt(m)) return null;
    const rg = rings(m.zone);
    if (!rg || !rg.list.length) return null;
    if (m.ai && m.ai.mode === 'combat' && m.ai.target != null) {
      const t = get(m.ai.target);
      if (t && !t.dead && Math.hypot(t.x - m.x, t.y - m.y) / 16 <= R.followPx) return null;   // at your side: it follows you in
    }
    // a foe caught inside a ring as it lit may walk out of that ring
    const own = ringAt(m);
    if (!own) return rg.set;
    const set = new Set(rg.set);
    for (const [x, y] of cells.get(own.lamp.id)) set.delete(x + y * 4096);
    return set;
  }

  // ---------------------------------------------------------------- lighting and putting out
  function light(zid, l, by) {
    const rs = recs(zid);
    const was = stateOf(zid, l);
    rs[l.id] = { until: now() + R.hold * HZ, at: now(), by: by ? by.id : null };
    ringCache.delete(zid);
    emit({ type: 'lamp', zone: zid, lamp: l.id, what: 'lit', by: by ? by.id : null, was: was.lit ? (was.gutter ? 'gutter' : 'lit') : 'out' });
    return true;
  }
  function snuff(zid, l, by) {
    if (l.hub) return false;
    const s = stateOf(zid, l);
    if (!s.lit) return false;
    recs(zid)[l.id] = { until: null, at: now(), by: null, snuffedBy: by ? by.template : null };
    ringCache.delete(zid);
    emit({ type: 'lamp', zone: zid, lamp: l.id, what: 'snuffed', by: by ? by.id : null });
    return true;
  }

  function interact(p, t) {
    const id = t.node && t.node.lamp;
    const ref = id && lampOf.get(id);
    if (!ref || p.zone !== ref.zone) return false;
    if (p.dead) return false;
    if (Math.hypot(p.x - t.x, p.y - t.y) / 16 > 40 + 24) { emit({ type: 'interact_fail', src: p.id, id: t.id, reason: 'range' }); return false; }
    const s = stateOf(ref.zone, ref.lamp);
    if (s.lit && !s.gutter) { emit({ type: 'interact_fail', src: p.id, id: t.id, reason: 'lit' }); return false; }
    if (p.lampCast) return false;
    p.lampCast = { lamp: id, obj: t.id, until: now() + Math.round(R.relight * HZ), x: p.x, y: p.y, hp: p.hp };
    emit({ type: 'cast_start', src: p.id, ability: RELIGHT, target: t.id, castTicks: Math.round(R.relight * HZ), node: id });
    return true;
  }
  function tickCast(p) {
    const c = p.lampCast;
    if (!c) return;
    if (p.dead || p.x !== c.x || p.y !== c.y || p.hp < c.hp || !lampOf.has(c.lamp) || lampOf.get(c.lamp).zone !== p.zone) {
      p.lampCast = null;
      emit({ type: 'cast_stop', src: p.id, ability: RELIGHT, target: c.obj, reason: 'interrupt' });
      return;
    }
    if (now() < c.until) return;
    p.lampCast = null;
    emit({ type: 'cast_stop', src: p.id, ability: RELIGHT, target: c.obj, reason: 'done' });
    const { zone, lamp } = lampOf.get(c.lamp);
    light(zone, lamp, p);
    // a quest that counts relights (Keep It Lit): its tally token, one a lamp of its list
    // partyuse (BACKLOG 187): and one for each party member in the zone whose quest still needs it (QS.partners)
    for (const q of content.lampQuests || []) {
      if (q.lamps && !q.lamps.includes(c.lamp)) continue;
      const QS = X.quests();
      if (!QS) continue;
      if (QS.needsItem(p, q.item) && X.bagAdd(p, q.item, 1, null, content) > 0) { emit({ type: 'loot', id: p.id, from: c.obj, gold: 0, items: [{ item: q.item, qty: 1 }] }); QS.onBag(p); }
      if (QS.partners) for (const m of QS.partners(p)) if (QS.needsItem(m, q.item)) QS.shareItem(m, p, q.item, c.obj);
    }
  }

  // ---------------------------------------------------------------- the open world tick
  const lastLit = new Map();        // lamp id -> lit last tick (for the gutter / out events)
  function tickZone(z) {
    const t = now();
    // the gutter and the going out
    for (const l of z.lamps) {
      if (l.hub) continue;
      const s = stateOf(z.id, l);
      const key = s.lit ? (s.gutter ? 'gutter' : 'lit') : 'out';
      const was = lastLit.get(l.id);
      if (was != null && was !== key && key !== 'lit') { ringCache.delete(z.id); emit({ type: 'lamp', zone: z.id, lamp: l.id, what: key, by: null }); }
      lastLit.set(l.id, key);
    }
    if (t % 5 !== 0) return;
    const ents = [...entsOfKind(state.ents, 'mob'), ...entsOfKind(state.ents, 'npc')];
    const heroes = entsOfKind(state.ents, 'player');
    for (const e of ents) {
      if (e.zone !== z.id || e.dead) continue;
      if (e.kind === 'mob') {
        const d = mobDef(e);
        // the Unlisted: a lit lamp it passes goes out (after it has burned its grace)
        if (d.snuffs) for (const l of z.lamps) {
          if (l.hub || tileDist(e, l.x, l.y) > R.snuffReach) continue;
          const rec = recs(z.id)[l.id];
          if (rec && rec.at != null && t - rec.at < R.snuffGrace * HZ) continue;
          if (snuff(z.id, l, e)) for (const p of heroes) if (p.zone === z.id && tileDist(p, l.x, l.y) <= 24) emit({ type: 'quest_hook', id: p.id, lines: [d.snuffLine || 'One of the Unlisted drifts past a lamp, and the lamp goes out.'] });
        }
        // the Snuffer: every lamp near the fight, when it starts and every snuffEvery seconds of it
        if (d.snuffRadius && e.ai && e.ai.mode === 'combat') {
          const every = (d.snuffEvery || 15) * HZ;
          if (e.lampSnuffAt == null || t >= e.lampSnuffAt) {
            e.lampSnuffAt = t + every;
            let n = 0;
            for (const l of z.lamps) if (!l.hub && tileDist(e, l.x, l.y) <= d.snuffRadius && snuff(z.id, l, e)) n++;
            if (n && d.snuffYell) emit({ type: 'yell', id: e.id, text: d.snuffYell });
          }
        } else if (d.snuffRadius && e.lampSnuffAt != null && (!e.ai || e.ai.mode !== 'combat')) e.lampSnuffAt = null;
        // the rim: a plain foe whose target stands in a ring it cannot reach gives up after rimLeash seconds
        if (e.ai && e.ai.mode === 'combat' && !exempt(e)) {
          const tg = e.ai.target != null ? get(e.ai.target) : null;
          const out = tg && !tg.dead && tg.zone === e.zone && ringAt(tg) && !ringAt(e) && Math.hypot(tg.x - e.x, tg.y - e.y) / 16 > R.followPx;
          if (out) { e.lampRim = e.lampRim ?? t; if (t - e.lampRim >= R.rimLeash * HZ) { e.lampRim = null; const A = X.ai(); if (A) A.reset(e); } }
          else e.lampRim = null;
        } else if (e.lampRim != null) e.lampRim = null;
      } else if (e.kind === 'npc' && npcDef(e).relights) {
        // Ysolde on the road (the escort): she relights the lamps she walks past
        for (const l of z.lamps) {
          if (l.hub || tileDist(e, l.x, l.y) > 2.6) continue;
          const s = stateOf(z.id, l);
          if (!s.lit || s.gutter) light(z.id, l, null);
        }
      }
    }
    syncObjects();
  }

  // ---------------------------------------------------------------- the Wick-Eater (a mine copy)
  const baseOf = (zid) => String(zid).split('#')[0];
  function heroesNear(m, reachTiles = 40) { return entsOfKind(state.ents, 'player').filter((p) => !p.dead && p.zone === m.zone && tileDist(p, m.x / TILE - 0.5, (m.y - 1) / TILE - 0.5) <= reachTiles).sort((a, b) => a.id - b.id); }
  const cagesOf = (m, def) => entsOfKind(state.ents, 'mob').filter((c) => c.zone === m.zone && c.template === def.cage);
  /** The chamber's lit corners: a cage still full of lamps (not drunk), or one broken open (its lamps freed). */
  function corners(m, def) { return cagesOf(m, def).filter((c) => c.dead || !c.lampDrunk).map((c) => ({ x: c.x, y: c.y, freed: !!c.dead })); }
  const inLight = (p, m, def) => corners(m, def).some((c) => Math.hypot(p.x - c.x, p.y - c.y) / TILE <= def.light);
  function swingsTo(m, h, swings) {
    const K = X.combat();
    if (!K || !h || h.dead || swings <= 0) return;
    const raw = K.rawAmount(m, h, { mobHit: swings }, {});
    K.dealDamage(m, h, raw, { ability: 'lb_snuff', school: 'shadow', canCrit: false });
  }
  function tickBoss(m, def) {
    const t = now();
    const inFight = !m.dead && m.ai && m.ai.mode === 'combat';
    if (!inFight) {
      if (m.lampFight) {                     // a reset (or a death): the cages fill again, the snuff rings go
        m.lampFight = null;
        if (!m.dead) for (const c of cagesOf(m, def)) c.lampDrunk = false;
      }
      return;
    }
    const F = m.lampFight || (m.lampFight = { t0: t, drinkAt: t + def.drinkEvery * HZ, snuffAt: t + def.snuff.first * HZ, turn: 0, marks: [] });
    const H = heroesNear(m);
    const solo = H.length <= 1;
    // drink a cage
    if (t >= F.drinkAt) {
      F.drinkAt = t + def.drinkEvery * HZ;
      const full = cagesOf(m, def).filter((c) => !c.dead && !c.lampDrunk).sort((a, b) => a.id - b.id);
      if (full.length) {
        const c = full[F.turn % full.length];
        c.lampDrunk = true;
        const amt = Math.round(m.hpMax * def.mend);
        m.hp = Math.min(m.hpMax, m.hp + amt);
        emit({ type: 'heal', src: m.id, dst: m.id, amount: amt, ability: 'lb_drink' });
        emit({ type: 'boss_mech', id: m.id, kind: 'drink', cage: c.id, zone: m.zone });
        if (def.drinkYell) emit({ type: 'yell', id: m.id, text: def.drinkYell });
      }
    }
    // snuff: a ring of dark under one hero, in turn
    if (t >= F.snuffAt && H.length) {
      F.snuffAt = t + def.snuff.every * HZ;
      const h = H[F.turn++ % H.length];
      if (!F.marks.some((k) => k.follow === h.id)) {
        F.marks.push({ follow: h.id, t0: t, t1: t + def.snuff.burst * HZ, solo });
        emit({ type: 'boss_mech', id: m.id, kind: 'snuff', target: h.id, zone: m.zone });
      }
    }
    // the rings: lamplight clears one; a small hit each second until then; the burst
    const keep = [];
    for (const k of F.marks) {
      const h = get(k.follow);
      if (!h || h.dead || h.zone !== m.zone) continue;
      if (inLight(h, m, def)) { emit({ type: 'boss_mech', id: m.id, kind: 'snuff_clear', target: h.id, zone: m.zone }); continue; }
      if (t >= k.t1) { swingsTo(m, h, k.solo ? def.snuff.soloSwings : def.snuff.swings); continue; }
      if ((t - k.t0) % HZ === 0 && t > k.t0) swingsTo(m, h, def.snuff.tick * (1 + (t - k.t0) / (k.t1 - k.t0)));
      keep.push(k);
    }
    F.marks = keep;
  }

  // ---------------------------------------------------------------- soot-blots split once when they die
  function tickSplit(e) {
    if (e.lampSplit || !e.dead) return;
    e.lampSplit = true;
    if (e.spawn && e.spawn.temporary) return;            // a split piece does not split again
    const sp = mobDef(e).split;
    const [tx, ty] = cellOf(e);
    for (let i = 0; i < (sp.count || 2); i++) {
      const z = (content.zones || {})[e.zone];
      let x = tx + (i ? 1 : -1), y = ty;
      if (!z || !z.collision[y] || z.collision[y][x] !== '.') { x = tx; y = ty; }
      const a = X.spawnMob({ zone: e.zone, mob: sp.mob, level: Math.max(1, e.level - 1), x, y, temporary: true });
      if (a && e.tagger != null) { const p = get(e.tagger); if (p && !p.dead && p.zone === e.zone) { a.threat = a.threat || {}; a.threat[p.id] = 1; if (a.ai) a.ai.mode = 'aggro'; } }
    }
  }

  const PLACES = new Set(content.lampPlaces || []);      // the places the Wick-Eater and the soot-blots live in (copies of them)
  let spawned = false;
  function tick() {
    if (!spawned) { spawned = true; spawnObjects(); }
    const heroes = entsOfKind(state.ents, 'player');
    for (const e of heroes) if (e.lampCast) tickCast(e);
    for (const z of zones) if (heroes.some((p) => p.zone === z.id)) tickZone(z); else syncObjects(true);
    if (!(anyBoss || splitters.size) || !heroes.some((p) => PLACES.has(baseOf(p.zone)))) return;
    for (const e of entsOfKind(state.ents, 'mob')) {
      if (!PLACES.has(baseOf(e.zone))) continue;
      if (anyBoss && BOSSES[e.template]) tickBoss(e, BOSSES[e.template]);
      if (splitters.has(e.template) && e.dead && !e.lampSplit) tickSplit(e);
      else if (splitters.has(e.template) && !e.dead && e.lampSplit) e.lampSplit = false;   // respawned
    }
  }

  // ---------------------------------------------------------------- the snapshot, the save
  function view(zid) {
    const z = byZone[zid];
    const out = {};
    if (z) {
      out.lamps = {};
      for (const l of z.lamps) { const s = stateOf(zid, l); out.lamps[l.id] = Math.round(s.k * 100) / 100; }
    }
    if (anyBoss) for (const m of entsOfKind(state.ents, 'mob')) {
      if (m.zone !== zid || !BOSSES[m.template]) continue;
      const def = BOSSES[m.template];
      out.cages = cagesOf(m, def).map((c) => ({ id: c.id, x: c.x / 16, y: c.y / 16, lit: c.dead || !c.lampDrunk, freed: !!c.dead }));
      out.light = def.light;
      out.snuff = (m.lampFight ? m.lampFight.marks : []).map((k) => { const h = get(k.follow); return h ? { follow: k.follow, x: h.x / 16, y: h.y / 16, k: Math.min(1, (now() - k.t0) / Math.max(1, k.t1 - k.t0)) } : null; }).filter(Boolean);
    }
    return Object.keys(out).length ? out : null;
  }
  function saveOf() {
    const out = {};
    for (const z of zones) {
      const o = {};
      for (const l of z.lamps) {
        if (l.hub) continue;
        const rec = recs(z.id)[l.id];
        if (rec && rec.until != null && rec.until > now()) o[l.id] = Math.round((rec.until - now()) / HZ);
      }
      if (Object.keys(o).length) out[z.id] = o;
    }
    return Object.keys(out).length ? { lamps: out } : {};
  }
  /** A hero's save brings back the holds it knew (never longer than a fresh relight; a lamp already lit longer keeps its own). */
  function restore(p, spec) {
    const L = spec && spec.lamps;
    if (!L || typeof L !== 'object') return;
    for (const [zid, o] of Object.entries(L)) {
      const z = byZone[zid];
      if (!z || !o || typeof o !== 'object') continue;
      for (const [id, left] of Object.entries(o)) {
        const l = z.lamps.find((x) => x.id === id);
        const s = Number(left);
        if (!l || l.hub || !Number.isFinite(s) || s <= 0) continue;
        const until = now() + Math.round(Math.min(R.hold, s) * HZ);
        const rec = recs(zid)[id];
        if (!rec || rec.until == null || rec.until < until) recs(zid)[id] = { until, at: now() - R.snuffGrace * HZ, by: p.id };
      }
      ringCache.delete(zid);
    }
  }
  return { tick, sense, shutFor, interact, view, saveOf, restore, lampAt, light, snuff, ringAt, rules: R };
}
