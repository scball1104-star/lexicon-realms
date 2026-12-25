// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md): swimming, diving, breath. Pure and deterministic: no
// Math.random, no clock, everything counted in sim ticks (20 a second). Loaded only with ?underwater=1: the content
// carries it (src/data/underwater_content.js sets content.swim = { create: createSwim, rules }), and src/sim/world.js
// makes it only when content.swim is there, so the game with the flag off never builds or runs any of this.
//
//   SW.can(e)                    the hero knows Swim (the Reed Breather is in their Dive Kit)
//   SW.moveOpts(e)               collision options for this hero's step ({ swim: true } over deep water; band walls)
//   SW.speedK(e)                 0.7 while swimming (on the surface or under it), else 1
//   SW.handles(cmd, e)           swim_dive { id } | swim_rise | jump while under water (= Rise, the desktop's Space)
//   SW.interact(e, t)            a dive spot object (the talk key or the phone's Dive button)
//   SW.tickPlayer(e)             a land mount drops you at the water; breath drains, refills; empty breath hurts; Rise
//   SW.afterDeadTick(e, zoneWas) a hero who fell under water wakes on the bank by the dive spot (not at a far lantern)
//   SW.spawnObjects(add, nextId) the dive spots (objects; invisible to a hero who cannot swim, drawn by the client)
//   SW.observe(ev)               quest accept gives the kit; a secret cache with a page records the page
//   SW.restore(e, spec)          save `swim: { kit, found, gift }` (missing = none; SAVE_VERSION unchanged)
//   SW.saveOf(e) / publicOf(e) / hudOf(e)
//
// Breath is kept in half-ticks: the Reed Breather holds 1200, the Shallows use 2 a tick (30 s), the surface, a rise shaft
// and an air pocket give back `refill` a tick. Empty: `drownPct` of health every `drownEvery` ticks (the
// realm_mech lava pattern: a periodic damage event, the kill rules as usual). Events:
//   swim_learn { id, kit }   swim_dive { id, spot, to }   swim_rise { id, to }   swim_low { id }   swim_empty { id }
//   swim_wake { id, zone, x, y }   swim_page { id, page, title, text }   swim_fail { id, reason, need? }
//
// Slice 2 (BACKLOG 228):
//   SW.inWater(e)                on deep water (the surface) or under it: the water mounts' medium (src/sim/mounts.js)
//   SW.useDraught(e, def, u)     the Kelp Draught (world.js useItem): +45 s for this dive (or the next one); with the Gift
//                                of the Tide, 20% swim speed for 2 minutes instead. null = drunk, else a refusal reason
//   SW.interact(e, kelpNode)     gather kelp (a swimmer; 2 a time; the node grows back in a minute, shared)
//   quest turn-in                the Gill Charm (rules.questKitDone): 60 s of breath
//   Cooking                      a swimmer who cooks knows the Kelp Draught (rules.recipe; kept in swim.found as 'r:kelp')
//   a water mount                rides only in water; a land mount still slides off at the edge (src/sim/mounts.js medium)
//   the class rules (rules.water, only under water): the Mender's Chorus gives every friend it heals 10 s of breath; the
//                                Warden's Taunt pulls the foe one tile toward her
// Events (slice 2): swim_draught { id, under, swift? }  swim_recipe { id, recipe }  swim_air { id, by, amount }
// swim_air { id, by, byName, amount }  swim_pull { id, by, px }  swim_fail reasons: had | cannot_swim | kelp_gone | kelp_far | bag_full
import { feetTile } from './collision.js';
import { SUB } from './constants.js';

export function createSwim(C, D) {
  const R = C.content.swim.rules;
  const { state, emit, tileToSub, distPx, moveTo } = D;
  const zones = C.content.zones;
  const spots = R.diveSpots || [];
  const spotById = new Map(spots.map((s) => [s.id, s]));
  const BR = R.breath;
  const tick = () => state.tick;
  const DR = R.draught || null, KL = R.kelp || null, WR = R.water || null;
  const waterMount = (k) => !!(k && (R.waterMounts || []).includes(k));
  const ownsWaterMount = (e) => !!(C.mounts && C.mounts.owned && C.mounts.owned(e).some(waterMount));
  const SWIFT = 'uw_kelp_swift';
  const swift = (e) => (e.auras || []).some((a) => a.id === SWIFT);

  // ------------------------------------------------------------------------------ the kit and the water
  const kitOf = (e) => (e.swim && e.swim.kit) || [];
  const can = (e) => kitOf(e).some((k) => R.kit[k] && R.kit[k].swim);
  // the bar's size: the best find in the kit, plus a Kelp Draught drunk for this dive (slice 2)
  const maxBreath = (e) => { let m = 0; for (const k of kitOf(e)) if (R.kit[k] && R.kit[k].breath > m) m = R.kit[k].breath; return (m || BR.base) + ((e.uw && e.uw.draught) || 0); };
  const bandOpen = (e) => { let b = 1; for (const k of kitOf(e)) if (R.kit[k] && R.kit[k].band > b) b = R.kit[k].band; return e.swim && e.swim.gift ? 4 : b; };
  const uwOf = (zid) => { const z = zones[zid]; return (z && z.underwater) || null; };
  const under = (e) => !!uwOf(e.zone);
  function onSurfaceWater(e) {
    if (under(e)) return false;
    const z = zones[e.zone]; if (!z) return false;
    const [tx, ty] = feetTile(e);
    return !!(z.collision[ty] && z.collision[ty][tx] === '~');
  }
  function bandAt(zid, tx, ty) { const u = uwOf(zid); if (!u) return 0; const r = u.bands[ty]; return r ? (Number(r[tx]) || 1) : 1; }
  const bandOf = (e) => { const [tx, ty] = feetTile(e); return bandAt(e.zone, tx, ty); };
  function inAir(e) {
    const u = uwOf(e.zone); if (!u) return true;
    const [tx, ty] = feetTile(e);
    for (const p of u.pockets) { const dx = tx - p.x, dy = ty - p.y; if (dx * dx + dy * dy <= p.r * p.r) return true; }
    const k = R.shaftReach;
    for (const s of u.shafts) if (tx >= s.x - k && tx < s.x + (s.w || 1) + k && ty >= s.y - k && ty <= s.y + k) return true;
    return false;
  }
  // the cells of a band the hero is not ready for (a soft wall), per zone and open band; none in slice 1's Shallows
  const shutMemo = new Map();
  function shutFor(e) {
    const u = uwOf(e.zone); if (!u) return null;
    const open = bandOpen(e), key = `${e.zone}|${open}`;
    if (shutMemo.has(key)) return shutMemo.get(key);
    const s = new Set();
    u.bands.forEach((r, ty) => { for (let tx = 0; tx < r.length; tx++) if ((Number(r[tx]) || 1) > open) s.add(tx + ty * 4096); });
    const out = s.size ? s : null;
    shutMemo.set(key, out);
    return out;
  }

  function ensure(e) {
    if (!e.uw) e.uw = { breath: maxBreath(e), low: false, empty: false, drownAt: 0, rise: 0, bandSaid: 0 };
    return e.uw;
  }

  // ------------------------------------------------------------------------------ movement
  function moveOpts(e) {
    if (e.kind !== 'player') return null;
    const sh = shutFor(e);
    if (!can(e) && !sh) return null;
    return { ...(can(e) ? { swim: true } : {}), ...(sh ? { shut: sh } : {}) };
  }
  function speedK(e) {
    if (e.kind !== 'player' || !(under(e) || onSurfaceWater(e))) return 1;
    return R.speed * (DR && swift(e) ? 1 + DR.swift : 1);      // slice 2: a Kelp Draught after the Gift: 20% faster swimming
  }
  const inWater = (e) => under(e) || onSurfaceWater(e);

  /** The soft wall: a hero pushing into a band they are not ready for hears why (once every 5 s). */
  function bandWall(e, u) {
    const [tx, ty] = feetTile(e), open = bandOpen(e);
    const nx = tx + Math.sign(e.mx || 0), ny = ty + Math.sign(e.my || 0);
    if (bandAt(e.zone, nx, ny) <= open && bandAt(e.zone, tx + Math.sign(e.mx || 0), ty) <= open && bandAt(e.zone, tx, ty + Math.sign(e.my || 0)) <= open) return;
    if (u.bandSaid && tick() - u.bandSaid < 100) return;
    u.bandSaid = tick();
    emit({ type: 'swim_fail', id: e.id, reason: 'band' });
  }

  // ------------------------------------------------------------------------------ dive, rise, wake
  function spotNear(e) {
    let best = null, bd = Infinity;
    for (const o of state.ents) {
      if (o.kind !== 'object' || !o.dive || o.zone !== e.zone) continue;
      const d = distPx(e, o);
      if (d <= R.diveReach && d < bd) { best = o; bd = d; }
    }
    return best;
  }
  function fail(e, reason, extra = {}) { emit({ type: 'swim_fail', id: e.id, reason, ...extra }); return false; }
  function dive(e, o) {
    if (e.dead) return false;
    const sp = o && o.dive ? spotById.get(o.dive.id) : null;
    if (!sp || o.zone !== e.zone) return fail(e, 'none');
    if (!can(e)) return fail(e, 'cannot');
    if ((e.level || 1) < (sp.minLevel || 1)) return fail(e, 'level', { need: sp.minLevel });
    if (distPx(e, o) > R.diveReach) return fail(e, 'far');
    if (!zones[sp.to]) return fail(e, 'none');
    { const mk = C.mounts && C.mounts.mountOf(e); if (mk && !waterMount(mk)) C.mounts.dismount(e, 'water'); }   // a water mount dives with you
    const from = e.zone;
    moveTo(e, sp.to, sp.tx, sp.ty, 'down');
    const u = ensure(e); u.rise = 0; u.low = false; u.empty = false;
    emit({ type: 'swim_dive', id: e.id, spot: sp.id, from, to: sp.to });
    return true;
  }
  function surfaceOf(zid) { const u = uwOf(zid); return u ? u.surface : null; }
  function rise(e) {
    if (e.dead || !under(e)) return fail(e, 'not_under');
    if (bandOf(e) > 1) return fail(e, 'deep');
    const u = ensure(e);
    if (u.rise) return false;
    u.rise = tick() + R.riseTicks;
    e.mx = 0; e.my = 0;
    emit({ type: 'swim_rise_start', id: e.id, until: u.rise });
    return true;
  }
  function finishRise(e) {
    const s = surfaceOf(e.zone); const u = ensure(e); u.rise = 0;
    if (!s || !zones[s.zone]) return;
    const from = e.zone;
    moveTo(e, s.zone, s.x, s.y, 'down');
    emit({ type: 'swim_rise', id: e.id, from, to: s.zone });
  }

  function handles(cmd, e) {
    const t = cmd && cmd.t;
    if (t === 'swim_dive') { const o = cmd.id != null ? D.get(cmd.id) : spotNear(e); if (o && o.dive) dive(e, o); else fail(e, 'none'); return true; }
    if (t === 'swim_rise') { rise(e); return true; }
    if (t === 'emote' && cmd.id === 'jump' && under(e) && !e.dead) { rise(e); return true; }   // Space under water: Rise
    // no riding in deep water, unless you own a water mount (then src/sim/mounts.js summons it: the medium rule)
    if (t === 'mount' && (under(e) || onSurfaceWater(e)) && !(C.mounts && C.mounts.mountOf(e)) && !ownsWaterMount(e)) { fail(e, 'water'); return true; }
    return false;
  }
  function interact(e, t) { return t && t.kelp ? gather(e, t) : dive(e, t); }

  // ------------------------------------------------------------------------------ slice 2: kelp and the Kelp Draught
  function gather(e, t) {
    if (e.dead || !KL) return false;
    if (!can(e)) return fail(e, 'cannot');
    if (t.zone !== e.zone || distPx(e, t) > KL.reach) return fail(e, 'kelp_far');
    if (tick() < t.kelp.readyAt) return fail(e, 'kelp_gone');
    const got = D.bagAdd ? D.bagAdd(e, KL.item, KL.qty) : 0;
    if (got < 1) return fail(e, 'bag_full');
    t.kelp.readyAt = tick() + KL.regrowTicks;
    emit({ type: 'loot', id: e.id, from: t.id, gold: 0, items: [{ item: KL.item, qty: got }] });
    if (D.onBag) D.onBag(e);
    return true;
  }
  /** The Kelp Draught (world.js useItem hands kind 'swim_draught' here): null when drunk, else why not. */
  function useDraught(e, def, u0) {
    if (!DR) return 'not_usable';
    if (!can(e)) { fail(e, 'cannot_swim'); return 'cannot_swim'; }
    if (e.swim && e.swim.gift) {             // breathing for good: the draught is a burst of speed instead (never junk)
      if (C.combat) C.combat.applyAura(e, e, { id: SWIFT, name: 'Kelp Swiftness', icon: 'wayfinder_light_foot', kind: 'buff', duration: DR.swiftSecs, unique: 'global' }, {});
      emit({ type: 'swim_draught', id: e.id, under: under(e), swift: true });
      return null;
    }
    const u = ensure(e);
    if (u.draught) { fail(e, 'had'); return 'had'; }
    u.draught = DR.breath;
    if (under(e)) { u.draughtDove = true; u.breath = Math.min(maxBreath(e), u.breath + DR.breath); u.low = false; u.empty = false; u.drownAt = 0; }
    emit({ type: 'swim_draught', id: e.id, under: under(e) });
    return null;
  }
  /** The draught lasts one dive: it ends when the hero is back up (a rise, a shaft, a wake). */
  function draughtTick(e, u, sub) {
    if (!u.draught) return;
    if (sub) { u.draughtDove = true; return; }
    if (!u.draughtDove) return;
    u.draught = 0; u.draughtDove = false;
    u.breath = Math.min(u.breath, maxBreath(e));
  }
  /** A swimmer who cooks knows the Kelp Draught (and keeps knowing it: swim.found 'r:kelp' outlives a game without the flag). */
  function teachRecipe(e) {
    if (!R.recipe || !can(e) || !e.prof || !e.prof.skills || !e.prof.skills.cooking || !Array.isArray(e.prof.recipes)) return;
    if (!C.content.professions || !C.content.professions.recipes[R.recipe]) return;
    if (!e.prof.recipes.includes(R.recipe)) e.prof.recipes.push(R.recipe);
    if (!e.swim.found.includes('r:kelp')) { e.swim.found.push('r:kelp'); emit({ type: 'swim_recipe', id: e.id, recipe: R.recipe }); }
  }

  // ------------------------------------------------------------------------------ slice 2: the class rules under water
  let tauntBy = null;     // the Warden whose Taunt is firing right now (cast_start .. cast_stop of an instant cast)
  function chorusAir(ev) {
    const dst = D.get(ev.dst);
    if (!dst || dst.kind !== 'player' || dst.dead || !under(dst)) return;
    const u = ensure(dst), max = maxBreath(dst);
    if (u.breath >= max) return;
    const before = u.breath;
    u.breath = Math.min(max, u.breath + WR.chorusBreath);
    if (u.breath > 0) { u.empty = false; u.drownAt = 0; }
    if (u.breath >= max * BR.lowAt) u.low = false;
    emit({ type: 'swim_air', id: dst.id, by: ev.src, byName: (D.get(ev.src) || {}).name || null, amount: u.breath - before });
  }
  function tauntPull(ev) {
    const src = D.get(ev.src), m = D.get(ev.dst);
    if (!src || !m || m.kind !== 'mob' || m.dead || m.forced || m.zone !== src.zone || !under(src)) return;
    const d = distPx(src, m);
    const step = Math.min(WR.tauntPull, d - 20);          // one tile, never into the Warden
    if (!(step > 1)) return;
    const n = 4, ux = (src.x - m.x) / (d * SUB), uy = (src.y - m.y) / (d * SUB);
    m.forced = { vx: Math.round((ux * step * SUB) / n), vy: Math.round((uy * step * SUB) / n), left: n, arrive: null };
    emit({ type: 'swim_pull', id: m.id, by: src.id, px: Math.round(step) });
  }
  function classRules(ev) {
    if (!WR) return;
    if (ev.type === 'heal' && ev.ability === WR.chorusAbility && !ev.periodic) { const s = D.get(ev.src); if (s && under(s)) chorusAir(ev); return; }
    if (ev.type === 'cast_start' && ev.ability === WR.tauntAbility) { tauntBy = ev.src; return; }
    if (ev.type === 'cast_stop' && ev.ability === WR.tauntAbility) { tauntBy = null; return; }
    if (ev.type === 'aura_add' && ev.aura === 'warden_taunted' && tauntBy != null && ev.src === tauntBy) tauntPull(ev);   // each foe it taunts (one, or a ring with Builds 2)
  }

  // ------------------------------------------------------------------------------ the tick
  function tickPlayer(e) {
    if (e.dead) return;
    const sub = under(e), surf = !sub && onSurfaceWater(e);
    if (sub || surf) { const mk = C.mounts && C.mounts.mountOf(e); if (mk && !waterMount(mk)) C.mounts.dismount(e, 'water'); }   // land mounts stop at the edge
    if (!e.swim && !sub && !e.uw) return;    // a hero who never learned and is not under: nothing to count
    if (e.swim && (tick() + e.id) % 20 === 0) teachRecipe(e);   // slice 2: the Kelp Draught for a swimmer who cooks
    const u = ensure(e);
    draughtTick(e, u, sub);                 // slice 2: a Kelp Draught lasts one dive
    const max = maxBreath(e);
    if (u.rise) {
      e.mx = 0; e.my = 0;
      if (tick() >= u.rise) finishRise(e);
      return;
    }
    if (sub && (e.mx || e.my) && !e.moving) bandWall(e, u);   // pressing into a band you are not ready for: the soft wall says so
    if (!sub || inAir(e)) {
      if (u.breath < max) u.breath = Math.min(max, u.breath + BR.refill);
      if (u.breath >= max * BR.lowAt) u.low = false;
      u.empty = false; u.drownAt = 0;
      return;
    }
    const b = R.bands[bandOf(e)] || R.bands[1];
    if (e.swim && e.swim.gift && b.rate === 0) return;
    u.breath = Math.max(0, u.breath - b.rate);
    if (!u.low && u.breath > 0 && u.breath < max * BR.lowAt) { u.low = true; emit({ type: 'swim_low', id: e.id }); }
    if (u.breath > 0) return;
    if (!u.empty) { u.empty = true; u.drownAt = tick() + BR.drownEvery; emit({ type: 'swim_empty', id: e.id }); return; }
    if (tick() < u.drownAt) return;
    u.drownAt = tick() + BR.drownEvery;
    const amount = Math.max(1, Math.ceil(e.hpMax * BR.drownPct));
    const dealt = Math.min(e.hp, amount);
    e.hp = Math.max(0, e.hp - amount);
    emit({ type: 'damage', src: e.id, dst: e.id, ability: 'swim_drown', school: 'physical', amount: dealt, crit: false, result: 'hit', absorbed: 0, blocked: 0, overkill: amount - dealt, periodic: true });
    if (C.onDamaged) C.onDamaged(e);
    if (e.hp <= 0 && C.combat) C.combat.kill(e, null);
  }

  /** After a dead hero's tick: they fell in `zoneWas` (under water) and the respawn moved them: wake on the bank. */
  function afterDeadTick(e, zoneWas) {
    if (e.dead || !zoneWas || e.zone === zoneWas) return;
    const s = surfaceOf(zoneWas);
    if (!s || !zones[s.zone]) return;
    const u = ensure(e); u.draught = 0; u.draughtDove = false; u.breath = maxBreath(e); u.low = false; u.empty = false; u.rise = 0;
    moveTo(e, s.zone, s.x, s.y, 'down');
    emit({ type: 'swim_wake', id: e.id, zone: s.zone, x: s.x, y: s.y });
  }

  // ------------------------------------------------------------------------------ objects, quests, pages
  function spawnObjects(add, nextId) {
    for (const sp of spots) {
      if (!zones[sp.zone]) continue;
      const [x, y] = tileToSub(sp.x, sp.y);
      add({ id: nextId(), kind: 'object', zone: sp.zone, x, y, dir: 'down', moving: false, name: sp.name, level: 1, faction: 'neutral', sprite: 'uw_dive', template: sp.id,
        hp: 1, hpMax: 1, res: null, target: null, cast: null, auras: [], cd: {}, gcdUntil: 0, dead: false, dive: { id: sp.id, to: sp.to, minLevel: sp.minLevel || 1 } });
    }
    // slice 2: the kelp nodes of every underwater zone (sorted zone ids: the same ids on every client)
    if (!KL) return;
    for (const zid of Object.keys(zones).sort()) {
      const u = uwOf(zid);
      for (const [tx, ty] of (u && u.kelpNodes) || []) {
        const [x, y] = tileToSub(tx, ty);
        add({ id: nextId(), kind: 'object', zone: zid, x, y, dir: 'down', moving: false, name: 'Sea Kelp', level: 1, faction: 'neutral', sprite: 'uw_kelp', template: `uw_kelp_${zid}_${tx}_${ty}`,
          hp: 1, hpMax: 1, res: null, target: null, cast: null, auras: [], cd: {}, gcdUntil: 0, dead: false, kelp: { readyAt: 0 } });
      }
    }
  }
  function learn(e, kitId) {
    if (!R.kit[kitId]) return;
    if (!e.swim) e.swim = { kit: [], found: [], gift: false };
    if (e.swim.kit.includes(kitId)) return;
    e.swim.kit.push(kitId);
    const u = ensure(e); u.breath = maxBreath(e);
    emit({ type: 'swim_learn', id: e.id, kit: kitId });
  }
  /** A water mount bought (or later earned) is kept in the swim field too ('m:<kind>'), so a game without the flag, which has
   *  no such mount and drops it from the save's mounts list, cannot lose it (restore puts the summon back). */
  function keepMount(e, kind) {
    if (!e.swim) e.swim = { kit: [], found: [], gift: false };
    if (!e.swim.found.includes(`m:${kind}`)) e.swim.found.push(`m:${kind}`);
  }
  function observe(ev) {
    classRules(ev);
    if (ev.type === 'quest' && ev.kind === 'accept' && R.questKit[ev.quest]) { const e = D.get(ev.id); if (e && e.kind === 'player') learn(e, R.questKit[ev.quest]); return; }
    if (ev.type === 'quest' && ev.kind === 'turnin' && R.questKitDone && R.questKitDone[ev.quest]) { const e = D.get(ev.id); if (e && e.kind === 'player') learn(e, R.questKitDone[ev.quest]); return; }
    if (ev.type === 'mount_learn' && waterMount(ev.kind)) { const e = D.get(ev.id); if (e && e.kind === 'player') keepMount(e, ev.kind); return; }
    if (ev.type === 'secret_found' && R.pageAt[ev.secret]) {
      const e = D.get(ev.id); if (!e || e.kind !== 'player') return;
      if (!e.swim) e.swim = { kit: [], found: [], gift: false };
      const pg = R.pages[R.pageAt[ev.secret]];
      if (!pg || e.swim.found.includes(pg.id)) return;
      e.swim.found.push(pg.id);
      emit({ type: 'swim_page', id: e.id, page: pg.id, title: pg.title, text: pg.text });
    }
  }

  // ------------------------------------------------------------------------------ save, snapshot, HUD
  function restore(e, spec) {
    const s = spec && spec.swim;
    if (!s || typeof s !== 'object') return;
    const kit = Array.isArray(s.kit) ? [...new Set(s.kit.filter((k) => typeof k === 'string' && R.kit[k]))] : [];
    const found = Array.isArray(s.found) ? [...new Set(s.found.filter((k) => typeof k === 'string' && /^[a-z0-9_:]{1,48}$/.test(k)))].slice(0, 200) : [];
    e.swim = { kit, found, gift: s.gift === true };
    // slice 2: a hero who handed in a kit quest has its find (a save from a game that lost the kit field heals itself)
    for (const [q, k] of Object.entries(R.questKitDone || {})) if ((e.questsDone || []).includes(q) && R.kit[k] && !e.swim.kit.includes(k)) e.swim.kit.push(k);
    // a water mount kept here comes back if the mounts list lost it (a save from a game without the flag)
    const MK = C.content.mounts && C.content.mounts.kinds;
    for (const f of found) {
      const k = f.startsWith('m:') ? f.slice(2) : null;
      if (k && waterMount(k) && MK && MK[k] && !(e.known || []).includes(MK[k].ability)) (e.known = e.known || []).push(MK[k].ability);
    }
    ensure(e);
  }
  const saveOf = (e) => (e.swim ? { swim: { kit: [...e.swim.kit], found: [...e.swim.found], gift: !!e.swim.gift } } : {});
  function publicOf(e) {
    if (!e.swim && !under(e)) return {};
    const u = e.uw || null, max = maxBreath(e);
    return { swim: { can: can(e), under: under(e), surf: onSurfaceWater(e), breath: u ? u.breath : max, max, rising: !!(u && u.rise) } };
  }
  function hudOf(e) {
    if (!e.swim && !under(e)) return null;
    const u = ensure(e), max = maxBreath(e), sub = under(e);
    const sp = can(e) && !sub ? spotNear(e) : null;
    const band = sub ? bandOf(e) : 0;
    return { can: can(e), under: sub, surf: onSurfaceWater(e), breath: u.breath, max, pct: Math.round((u.breath / max) * 100), low: !!u.low, empty: !!u.empty, draught: u.draught || 0,
      band, bandName: band ? (R.bands[band] || {}).name || '' : '', air: sub && inAir(e), canRise: sub && band <= 1 && !e.dead && !u.rise, rising: !!u.rise,
      riseLeft: u.rise ? Math.max(0, u.rise - tick()) : 0, dive: sp ? sp.id : null, kit: [...kitOf(e)], found: e.swim ? [...e.swim.found] : [] };
  }

  return { can, maxBreath, under, onSurfaceWater, inWater, bandOf, inAir, moveOpts, speedK, handles, interact, dive, rise, tickPlayer, afterDeadTick,
    spawnObjects, observe, learn, restore, saveOf, publicOf, hudOf, spotNear, useDraught, gather, waterMount };
}
