// The Long Descent, the sim side (BACKLOG 219, slice 1; D:/LQOnline/descent/BRIEF.md). Pure: no clock, no Math.random.
// Imports nothing outside src/sim/: the floors come through content.zones (made on first use from the run seed,
// src/data/descent.js) and the rules, streams and place records through content.descent.
//
//   const DS = createDescent(D)   D = { state, content, emit, get, C, DG, tileToSub, add, remove, nextId, rollGear, bagAdd, equip }
//   DS.start(id, run)             system action (src/descent/flow.js, like addPlayer): put run hero `id` on its floor.
//                                 run = { seed, landing: 1 | 5 | 10, deepest, rid?, real?, carry?, keeps? }: landing 1 =
//                                 floor 1's start, 5 and 10 = those landings; real = { level, cleared } the REAL hero's
//                                 level and the boss floors it has beaten (its Deepfound pieces are made for it); carry =
//                                 up to 2 of its Deepfound pieces (copies, made the run hero's level); keeps = keepsake ids
//   DS.isRunZone(zid)             a Long Descent floor or landing (or a copy of one)
//   DS.isRunHero(e)               e.descent is set (the temporary hero; main.js saveState never saves one as a hero)
//   DS.tick()                     the stair: a run hero standing on an open stair goes down
//   DS.observe(ev)                a new floor copy gets its chests and stair; a boss floor's open when its boss falls;
//                                 a run hero who falls ends the run (event descent { kind: 'end', reason: 'fell' })
//   DS.interact(e, t)             a chest (take its find; the other two shut) or the stair
//   DS.onKill(mob, p)             world.js killCreditFor: a foe in a run drops nothing from the world's stream
//   DS.hudOf(e)                   the HUD block's `descent` part: floor, deepest, the nearest chest's find, the landing
//   DS.planOf(seed, cls, floor)   what a seed puts on a floor for a class: { layout, foes, finds } (tests, row 221)
//   DS.doorLive(on)               descentfix1: the door is open (main.js, ?descent=1): from then on plain foes keep off a small
//                                 ring round the door spot (rules.doorKeep tiles) and do not notice a hero standing at the door
//   DS.doorShut(m) / DS.sense(m, p, r)   world.js moveEntity / ai.js aggroRadius hooks for that ring, as a lit lamp's
//                                 (src/sim/lamps.js): null or the shut cells; -1 when foe m may not notice hero p
//
// Events: descent { kind: 'start' | 'resume' | 'floor' | 'landing' | 'end' | 'find' | 'boss' | 'deep', id, floor, ... } ;
//         descent_fail { id, reason }. 'deep' carries the award for the REAL hero ({ id, floor, item?, inst?, mark? }): the
//         sim never writes it; the flow does, once, through src/descent/drop_writer.js.
//
// The run hero is a separate player entity (src/descent/flow.js): the real hero is not in the world during a run, so no
// rule here can touch it. A run's random choices come only from content.descent.rng(seed, label) streams.
import { itemName } from './loot.js';

const TILE = 256;

export function createDescent(D) {
  const { state, content, emit, get, C, DG } = D;
  const DX = content.descent;
  const R = DX.rules;
  const zones = content.zones;
  const PL = content.dungeons || (content.dungeons = {});
  const base = (id) => { const s = String(id); const i = s.indexOf('#'); return i < 0 ? s : s.slice(0, i); };
  const parse = (zid) => (zid == null ? null : DX.parse(base(zid)));
  const isRunZone = (zid) => !!parse(zid);
  const isRunHero = (e) => !!(e && e.kind === 'player' && e.descent);
  const tileOf = (e) => [Math.floor(e.x / TILE), Math.floor((e.y - 1) / TILE)];
  const copies = () => (state.copies = state.copies || {});
  const fail = (e, reason) => { emit({ type: 'descent_fail', id: e.id, reason }); return false; };
  // start() is a system action between steps: the world's event list is cleared at the next step, so the run hero's own
  // zone and descent events are kept here and emitted again on that step (the loading card, the toasts, the log)
  let later = [];
  // the run heroes, so the tick never walks the whole world (a full scan every 40 ticks finds one a restore brought back)
  const runners = new Set();

  function ensure(b) {
    if (!isRunZone(b)) return null;
    const z = zones[b];
    if (!z || !z.descent) return null;
    if (!PL[b]) PL[b] = DX.place(z);
    return PL[b];
  }

  // ---------------------------------------------------------------- moving the hero (rift.js moveTo, world.js checkJoin)
  function moveTo(p, zid, tx, ty, dir) {
    const from = p.zone;
    const [x, y] = D.tileToSub(tx, ty);
    p.zone = zid; p.x = x; p.y = y; p.mx = 0; p.my = 0; p.moving = false; p.dir = dir;
    p.target = null; p.autoOn = false; p.combo = null; p.forced = null;
    if (p.cast && C.combat) C.combat.cancelCast(p, 'move');
    const inf = DG.info(zid);
    emit({ type: 'zone', id: p.id, from, to: zid, x: tx, y: ty, ...(inf ? { kind: inf.kind, base: inf.base, name: inf.name, levels: inf.levels, label: inf.label } : {}) });
    if (C.prog && from !== zid) C.prog.onZoneEnter(p);
  }
  function goTo(p, b) {
    if (!ensure(b)) return null;
    const z = zones[b];
    const zid = DG.enter(p, b);
    moveTo(p, zid, z.arrival[0], z.arrival[1], 'up');
    return zid;
  }
  function heal(p) {
    if (p.dead) return;
    p.hp = p.hpMax;
    if (p.res && p.res.kind === 'mana') p.res.cur = p.res.max;
  }
  // the stair's lift: a run hero reaching floor f is raised to at least DESCENT_RULES.heroLevel[f] (fast levelling, inside
  // the run only); Builds 2 spends the new talent points on the suggested path (the brief: nobody reads a talent screen
  // in a cave)
  function lift(p, f) {
    const want = R.heroLevel[f] || 1;
    let guard = 0;
    while (p.level < want && guard++ < 60) {
      const need = Math.max(1, C.prog.xpToNext(p.level) - (p.xp || 0));
      C.prog.grantXp(p, need, 'descent', { floor: f });
    }
    if (C.b2 && p.b2 && p.build) { try { C.b2.spendSuggested(p); } catch { /* the build keeps its points */ } }
  }

  // ---------------------------------------------------------------- the run
  function start(id, run) {
    const p = get(id);
    if (!p || p.kind !== 'player' || !run) return false;
    if (p.descent) return false;
    const seed = run.seed >>> 0;
    const landing = (DX.landings || [1, R.bossEvery]).includes(run.landing) ? run.landing : 1;
    const real = run.real && typeof run.real === 'object' ? { level: Math.max(1, run.real.level | 0), cleared: Array.isArray(run.real.cleared) ? [...run.real.cleared] : [] } : null;
    p.descent = { seed, rid: run.rid != null ? String(run.rid) : String(seed), floor: landing, landing, deepest: Math.max(landing, run.deepest | 0), cls: p.cls, over: null,
      real, keeps: [], deep: [], carried: 0 };
    runners.add(p.id);
    setKeeps(p, Array.isArray(run.keeps) ? run.keeps : []);
    if (landing === 1 && Array.isArray(run.carry)) carryIn(p, run.carry);   // a landing hero's save already wears them
    const zid = landing === 1 ? goTo(p, DX.floorId(seed, 1)) : goTo(p, DX.landingId(seed, landing));
    if (!zid) { delete p.descent; delete p.keepPw; return false; }
    p.descent.carried = carriedOf(p).length;
    heal(p);
    const inf = DG.info(zid);
    const zev = { type: 'zone', id: p.id, from: null, to: zid, x: Math.floor(p.x / TILE), y: Math.floor((p.y - 1) / TILE),
      ...(inf ? { kind: inf.kind, base: inf.base, name: inf.name, levels: inf.levels, label: inf.label } : {}) };
    later.push(zev, { type: 'descent', kind: run.resume ? 'resume' : 'start', id: p.id, floor: landing, landing: landing > 1, seed, deepest: p.descent.deepest });
    if (landing > 1) later.push({ type: 'descent', kind: 'landing', id: p.id, floor: landing, deepest: p.descent.deepest, resumed: true });
    return true;
  }
  function down(p) {
    const ds = p.descent;
    const f = ds.floor;
    const here = parse(p.zone);
    if (!here) return false;
    if (DX.isBossFloor(f) && !here.landing) {
      goTo(p, DX.landingId(ds.seed, f));
      heal(p);
      emit({ type: 'descent', kind: 'landing', id: p.id, floor: f, deepest: ds.deepest });
      return true;
    }
    if (f >= R.floors) return fail(p, 'not_yet');          // the floor 10 landing's stair down is shut (deeper is the next piece)
    const nf = f + 1;
    ds.floor = nf;
    ds.deepest = Math.max(ds.deepest, nf);
    lift(p, nf);
    rescaleCarried(p);
    goTo(p, DX.floorId(ds.seed, nf));
    heal(p);
    emit({ type: 'descent', kind: 'floor', id: p.id, floor: nf, deepest: ds.deepest, level: p.level });
    return true;
  }

  // ---------------------------------------------------------------- chests and the stair (objects in the hero's copy)
  const C2 = content.dropRules ? { ...content, dropRules: { ...content.dropRules, classBias: 1 } } : content;
  /** The three finds of a floor for a class, from the run seed alone (chest k's own stream; the keepsake chest from the
   *  floor's 'f<f>:keep' stream, the keepsake itself the f-th of the run's own order). */
  const orders = new Map();
  const keepOrderOf = (seed) => { if (!orders.has(seed)) { if (orders.size > 8) orders.clear(); orders.set(seed, DX.keepOrder ? DX.keepOrder(seed) : []); } return orders.get(seed); };
  function findsOf(seed, f, cls) {
    const out = [];
    const L = (R.foeLevel[f] || 1) + (R.findIlvl | 0);
    const order = keepOrderOf(seed);
    const kk = R.keepChests && order.length ? DX.rng(seed, `f${f}:keep`).int(0, R.finds - 1) : -1;
    for (let k = 0; k < R.finds; k++) {
      if (k === kk) { out.push({ kind: 'keep', id: order[(f - 1) % order.length] }); continue; }
      const rng = DX.rng(seed, `f${f}:c${k}`);
      const rarity = rng.pick(R.findRarity);
      const g = D.rollGear({ content: C2, rng }, { ilvl: L, source: 'chest_gold', cls, rarity });
      out.push(g ? { kind: 'gear', item: g.item, inst: g.inst } : null);
    }
    return out;
  }
  function addObj(zid, tx, ty, fields) {
    const [x, y] = D.tileToSub(tx, ty);
    const e = D.add({
      id: D.nextId(), kind: 'object', zone: zid, x, y, dir: 'down', moving: false, level: 1, faction: 'neutral',
      hp: 1, hpMax: 1, res: null, target: null, cast: null, auras: [], cd: {}, gcdUntil: 0, dead: false, ...fields,
    });
    emit({ type: 'spawn', id: e.id, template: e.template, zone: zid, kind: 'object' });
    return e;
  }
  function openFloor(zid, owner) {
    const c = copies()[zid];
    const z = zones[zid];
    if (!c || !z || !z.descent || c.dsc) return;
    const p = owner && get(owner);
    const cls = (p && p.descent && p.descent.cls) || (p && p.cls) || 'warden';
    const meta = z.descent;
    c.dsc = { stair: null, chests: [], taken: null };
    if (!meta.landing) {
      const finds = findsOf(meta.seed, meta.floor, cls);
      meta.chests.forEach(([tx, ty], k) => {
        const ch = addObj(zid, tx, ty, { name: DX.text.chest, sprite: 'chest_gold', template: `dsc_chest_${k}`,
          node: { item: null, respawn: 0, channel: 0, perPlayer: true, readyAt: 0, secret: { id: `dsc_chest_${k}` } },
          dchest: { kind: 'descent', place: base(zid), opened: [] }, dsc: { kind: 'chest', k, find: finds[k] } });
        c.dsc.chests.push(ch.id);
      });
    }
    const st = addObj(zid, meta.stair[0], meta.stair[1], { name: DX.text.stair, sprite: 'dsc_stair', template: 'dsc_stair',
      node: { item: null, respawn: 0, channel: 0, perPlayer: true, readyAt: 0 }, dsc: { kind: 'stair', shut: !!meta.landing && meta.shut !== false } });
    c.dsc.stair = st.id;
  }
  function takeFind(p, t) {
    const c = copies()[t.zone];
    if (!c || !c.dsc) return fail(p, 'gone');
    if (c.dsc.taken != null) return fail(p, 'taken');
    const f = t.dsc.find;
    if (f && f.kind === 'gear') {
      if (D.bagAdd(p, f.item, 1, f.inst, content) < 1) return fail(p, 'bag_full');
      const slot = p.bag[p.bag.length - 1];
      if (slot && slot.item === f.item && D.equip) D.equip(p, { t: 'equip', uid: slot.uid, item: slot.item });   // worn at once: no bag fiddling in a cave
    } else if (f && f.kind === 'keep') {
      setKeeps(p, [...p.descent.keeps, f.id]);              // a keepsake: a rule for the rest of the run
    }
    c.dsc.taken = t.id;
    t.dchest.opened.push(p.id);
    emit({ type: 'descent', kind: 'find', id: p.id, floor: (p.descent || {}).floor,
      find: f ? (f.kind === 'keep' ? { kind: 'keep', keep: f.id, name: (DX.keepsakes[f.id] || {}).name } : { kind: f.kind, item: f.item, rarity: f.inst && f.inst.rarity }) : null });
    // the other two shut: they sink away
    for (const oid of c.dsc.chests) {
      if (oid === t.id) continue;
      const o = get(oid);
      if (o) { D.remove(o); emit({ type: 'despawn', id: o.id, template: o.template, zone: o.zone, kind: 'object', reason: 'shut' }); }
    }
    c.dsc.chests = [t.id];
    return true;
  }
  function interact(p, t) {
    if (!isRunHero(p) || !t.dsc || t.zone !== p.zone) return fail(p, 'not_here');
    const reach = (R.chestTiles || 2) * TILE;
    const inLanding = t.dsc.kind === 'stair' && !!(parse(t.zone) || {}).landing;   // the landing is one small safe room: its card's Go down button works from anywhere in it
    if (!inLanding && Math.hypot(p.x - t.x, p.y - t.y) > reach) { emit({ type: 'interact_fail', src: p.id, id: t.id, reason: 'range' }); return false; }
    if (t.dsc.kind === 'chest') return takeFind(p, t);
    if (t.dsc.kind === 'stair') return t.dsc.shut ? fail(p, 'not_yet') : down(p);
    return false;
  }

  // ---------------------------------------------------------------- keepsakes, Deepfound, carrying in (slice 2)
  /** The run hero's keepsakes: power records worn as e.keepPw (src/sim/stats.js powersOf: mods and procs as any power). */
  function setKeeps(p, ids) {
    const list = [...new Set(ids.filter((id) => DX.keepsakes && DX.keepsakes[id]))];
    p.descent.keeps = list;
    if (list.length) p.keepPw = list.map((id) => DX.keepsakes[id]); else delete p.keepPw;
    if (C.stats) { const hp = p.hp; C.stats.recalc(p); if (!p.dead) p.hp = Math.max(1, Math.min(p.hpMax, hp)); }
  }
  /** A boss floor's award for the REAL hero (the brief: a sure thing the first time that hero beats the floor, a chance
   *  after that; item level = its level + 3 or 4; the floor 10 depth mark). The piece comes from the run seed's own
   *  streams 'deep<f>' and 'deep<f>:roll', so the same seed and hero give the same piece. Emitted, never written here. */
  function award(p, f) {
    const ds = p.descent, DR = R.deep;
    if (!DR || !ds.real) return null;
    const mark = R.marks && R.marks[f] ? f : null;
    let piece = null;
    if (DR.floors.includes(f)) {
      const first = !ds.real.cleared.includes(f);
      if (first || DX.rng(ds.seed, `deep${f}:roll`).chance(DR.again)) piece = deepPiece(ds, f);
    }
    if (!piece && !mark) return null;
    const a = { id: `${ds.rid}:${f}`, floor: f, ...(piece ? { item: piece.item, inst: piece.inst } : {}), ...(mark ? { mark } : {}) };
    ds.deep.push({ floor: f, item: a.item || null, name: piece ? itemName(content, piece) : null, mark, award: JSON.parse(JSON.stringify(a)) });   // award: the flow's sweep if the event is lost
    emit({ type: 'descent', kind: 'deep', id: p.id, floor: f, award: JSON.parse(JSON.stringify(a)) });
    return a;
  }
  function deepPiece(ds, f) {
    const DR = R.deep;
    const { ilvl, req } = DX.deepLevels(ds.real.level, f);
    const g = D.rollGear({ content: C2, rng: DX.rng(ds.seed, `deep${f}`) }, { ilvl, source: 'chest_gold', cls: ds.cls, rarity: DR.rarity });
    if (!g) return null;
    g.inst.bind = 'pickup';                                // bound to the hero: never traded
    g.inst.deep = { floor: f, req };                       // its own wear level (src/sim/loot.js resolveItem), its colour, its low price
    return { item: g.item, inst: g.inst };
  }
  // a carried piece inside the run: the real piece's numbers kept in inst.carried, the run copy at the run hero's level
  function scaled(orig, L) {
    const o = orig.carried || { ilvl: orig.ilvl, affixes: orig.affixes || [] };
    const lv = Math.max(1, Math.min(o.ilvl, L | 0));
    const k = o.ilvl > 0 ? lv / o.ilvl : 1;
    const { carried: _c, ...rest } = orig;
    return { ...rest, ilvl: lv, affixes: (o.affixes || []).map((a) => ({ ...a, value: a.value > 0 ? Math.max(1, Math.round(a.value * k)) : a.value })),
      deep: { ...(orig.deep || {}), req: 1 }, carried: { ilvl: o.ilvl, affixes: JSON.parse(JSON.stringify(o.affixes || [])) } };
  }
  function carryIn(p, list) {
    const max = (R.deep && R.deep.carry) || 2;
    for (const x of list.slice(0, max)) {
      if (!x || typeof x.item !== 'string' || !x.inst || !x.inst.deep || !content.items[x.item]) continue;
      const inst = scaled(JSON.parse(JSON.stringify(x.inst)), p.level);
      if (D.bagAdd(p, x.item, 1, inst, content) < 1) continue;
      const slot = p.bag[p.bag.length - 1];
      if (slot && slot.item === x.item && D.equip) D.equip(p, { t: 'equip', uid: slot.uid, item: slot.item });
    }
    if (C.stats) { C.stats.recalc(p); p.hp = p.hpMax; }
  }
  function carriedOf(p) {
    const out = [];
    for (const v of Object.values(p.equip || {})) if (v && typeof v === 'object' && v.inst && v.inst.carried) out.push(v);
    for (const v of p.bag || []) if (v && v.inst && v.inst.carried) out.push(v);
    return out;
  }
  /** On each new floor the carried pieces grow with the run hero (never past their own item level). */
  function rescaleCarried(p) {
    let n = 0;
    for (const v of carriedOf(p)) { v.inst = scaled(v.inst, p.level); n++; }
    if (n && C.stats) { const f = p.hp / Math.max(1, p.hpMax); C.stats.recalc(p); p.hp = Math.max(1, Math.round(f * p.hpMax)); }
  }

  // ---------------------------------------------------------------- tick and events
  function onStair(p) {
    const c = copies()[p.zone];
    const t = c && c.dsc && c.dsc.stair != null ? get(c.dsc.stair) : null;
    if (!t || t.dsc.shut) return false;
    const [tx, ty] = tileOf(p), [sx, sy] = tileOf(t);
    return Math.max(Math.abs(tx - sx), Math.abs(ty - sy)) <= (R.stairTiles | 0);
  }
  function tick() {
    if (later.length) { const l = later; later = []; for (const ev of l) emit(ev); }
    if (state.tick % 40 === 0) for (const e of state.ents) if (e.kind === 'player' && e.descent) runners.add(e.id);
    if (state.tick % 2 !== 0 || !runners.size) return;
    for (const id of [...runners].sort((a, b) => a - b)) {   // id order, as the world steps
      const p = get(id);
      if (!p || !p.descent) { runners.delete(id); continue; }
      if (p.dead || p.descent.over) continue;
      if (!isRunZone(p.zone)) {   // the floors have no way out but the stair: a run hero anywhere else has left the run
        p.descent.over = 'out';
        emit({ type: 'descent', kind: 'end', id: p.id, reason: 'out', floor: p.descent.floor, deepest: p.descent.deepest });
        continue;
      }
      if (!p.inCombat && onStair(p)) down(p);
    }
  }
  function observe(ev) {
    if (ev.type === 'copy_new' && isRunZone(ev.zone)) {
      const z = zones[ev.zone];
      const owner = (copies()[ev.zone] || {}).key;
      if (z && z.descent && !z.descent.boss) openFloor(ev.zone, owner != null && /^\d+$/.test(owner) ? +owner : null);
      else if (z && z.descent) { const c = copies()[ev.zone]; if (c) c.dscBoss = true; }
      return;
    }
    if (ev.type !== 'death') return;
    const e = get(ev.id);
    if (!e) return;
    if (ev.kind === 'player' && isRunHero(e) && !e.descent.over) {
      e.descent.over = 'fell';
      emit({ type: 'descent', kind: 'end', id: e.id, reason: 'fell', floor: e.descent.floor, deepest: e.descent.deepest });
      return;
    }
    if (ev.kind === 'mob' && isRunZone(e.zone) && e.spawn && e.spawn.boss) {
      const c = copies()[e.zone];
      if (c && c.dscBoss && !c.dsc) {
        const owner = /^\d+$/.test(String(c.key)) ? +c.key : (ev.killer != null ? ev.killer : null);
        openFloor(e.zone, owner);
        emit({ type: 'descent', kind: 'boss', id: owner, zone: e.zone, template: e.template });
        const p = owner != null ? get(owner) : null;
        const here = parse(e.zone);
        if (isRunHero(p) && here && !p.descent.over) award(p, here.floor);
      }
    }
  }
  function onKill() { return true; }

  // ---------------------------------------------------------------- HUD
  function hudOf(e) {
    if (!isRunHero(e)) return null;
    const ds = e.descent;
    const here = parse(e.zone);
    const out = { floor: ds.floor, deepest: ds.deepest, landing: !!(here && here.landing), seed: ds.seed, over: ds.over || null, chest: null, stair: null,
      last: ds.floor >= R.floors, keeps: (ds.keeps || []).map((id) => ({ id, name: DX.keepsakes[id].name, text: DX.keepsakes[id].text })),
      deep: (ds.deep || []).map((x) => ({ ...x })), carried: ds.carried | 0 };
    const c = copies()[e.zone];
    if (c && c.dsc) {
      let best = null, bd = (R.chestTiles || 2) * TILE + 1;
      for (const oid of c.dsc.chests) {
        const t = get(oid);
        if (!t || !t.dsc) continue;
        const d = Math.hypot(e.x - t.x, e.y - t.y);
        if (d < bd) { bd = d; best = t; }
      }
      if (best) {
        const f = best.dsc.find;
        out.chest = { id: best.id, k: best.dsc.k, taken: c.dsc.taken === best.id, choosing: c.dsc.taken == null,
          find: !f ? null : f.kind === 'keep' ? { kind: 'keep', id: f.id, name: DX.keepsakes[f.id].name, text: DX.keepsakes[f.id].text }
            : { kind: f.kind, item: f.item, inst: JSON.parse(JSON.stringify(f.inst || null)), name: itemName(content, { item: f.item, inst: f.inst }),
              slot: ((content.items || {})[f.item] || {}).slot || null } };
      }
      const st = c.dsc.stair != null ? get(c.dsc.stair) : null;
      if (st) out.stair = { id: st.id, open: !st.dsc.shut, near: Math.hypot(e.x - st.x, e.y - st.y) <= 3 * TILE };
    }
    return out;
  }

  /** What a seed puts on floor f for a class (tests and the weekly board): the layout, the foes, the three finds. */
  function planOf(seed, cls, f) {
    const z = zones[DX.floorId(seed, f)];
    return { layout: z.collision.join('|'), foes: z.spawns.map((s) => `${s.mob}:${s.level}:${s.x},${s.y}${s.boss ? ':boss' : ''}`), finds: findsOf(seed, f, cls) };
  }

  // ---------------------------------------------------------------- the door spot (descentfix1)
  // Barrow Shades wandering by the door started a fight there, so the door card said "Not while you are fighting". With the
  // door open, a plain foe (not an elite or a boss) keeps off a ring of rules.doorKeep tiles round the door spot (its cells are
  // shut to it, the word-door way) and does not notice a hero standing within rules.doorTiles of the spot. A foe already in a
  // fight may still follow the hero in: a breather at the door, not a wall. Nothing changes while the door is hidden.
  let doorOn = false, doorCells = null;
  const door = DX.door || null;
  const plainFoe = (m) => { const t = (content.mobs && content.mobs[m.template]) || {}; return !(t.elite || t.boss || (m.mob && m.mob.elite) || (m.spawn && m.spawn.boss)); };
  function doorLive(on) {
    doorOn = !!on && !!door;
    doorCells = null;
    if (!doorOn) return false;
    const r = R.doorKeep | 0;
    doorCells = new Set();
    for (let y = door.y - r; y <= door.y + r; y++) for (let x = door.x - r; x <= door.x + r; x++) if (x >= 0 && y >= 0) doorCells.add(x + y * 4096);
    return true;
  }
  const atDoor = (e, r) => { const [tx, ty] = tileOf(e); return Math.max(Math.abs(tx - door.x), Math.abs(ty - door.y)) <= r; };
  function doorShut(m) {
    if (!doorOn || !m || m.zone !== door.zone || (m.ai && m.ai.mode === 'combat') || !plainFoe(m)) return null;
    if (!atDoor(m, R.doorKeep | 0)) return doorCells;
    // a foe already inside the ring (it spawned or was standing there when the door opened) may walk out of it
    const set = new Set(doorCells);
    const [tx, ty] = tileOf(m);
    for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) set.delete(x + y * 4096);
    return set;
  }
  function sense(m, p, r) {
    if (!doorOn || !p || p.zone !== door.zone || m.zone !== door.zone) return r;
    if (!atDoor(p, R.doorTiles | 0) || !plainFoe(m)) return r;
    return m.threat && m.threat[p.id] ? r : -1;   // a foe already fighting this hero still sees it
  }

  return { start, down, tick, observe, interact, onKill, hudOf, planOf, findsOf, isRunZone, isRunHero, ensure, award, deepPiece, carriedOf, doorLive, doorShut, sense,
    get doorOn() { return doorOn; } };
}
