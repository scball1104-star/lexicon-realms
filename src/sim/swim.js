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
import { feetTile } from './collision.js';

export function createSwim(C, D) {
  const R = C.content.swim.rules;
  const { state, emit, tileToSub, distPx, moveTo } = D;
  const zones = C.content.zones;
  const spots = R.diveSpots || [];
  const spotById = new Map(spots.map((s) => [s.id, s]));
  const BR = R.breath;
  const tick = () => state.tick;

  // ------------------------------------------------------------------------------ the kit and the water
  const kitOf = (e) => (e.swim && e.swim.kit) || [];
  const can = (e) => kitOf(e).some((k) => R.kit[k] && R.kit[k].swim);
  const maxBreath = (e) => { let m = 0; for (const k of kitOf(e)) if (R.kit[k] && R.kit[k].breath > m) m = R.kit[k].breath; return m || BR.base; };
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
  function speedK(e) { return e.kind === 'player' && (under(e) || onSurfaceWater(e)) ? R.speed : 1; }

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
    if (C.mounts && C.mounts.mountOf(e)) C.mounts.dismount(e, 'water');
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
    if (t === 'mount' && (under(e) || onSurfaceWater(e)) && !(C.mounts && C.mounts.mountOf(e))) { fail(e, 'water'); return true; }
    return false;
  }
  function interact(e, t) { return dive(e, t); }

  // ------------------------------------------------------------------------------ the tick
  function tickPlayer(e) {
    if (e.dead) return;
    const sub = under(e), surf = !sub && onSurfaceWater(e);
    if ((sub || surf) && C.mounts && C.mounts.mountOf(e)) C.mounts.dismount(e, 'water');   // land mounts stop at the edge
    if (!e.swim && !sub && !e.uw) return;    // a hero who never learned and is not under: nothing to count
    const u = ensure(e), max = maxBreath(e);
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
    const u = ensure(e); u.breath = maxBreath(e); u.low = false; u.empty = false; u.rise = 0;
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
  }
  function learn(e, kitId) {
    if (!R.kit[kitId]) return;
    if (!e.swim) e.swim = { kit: [], found: [], gift: false };
    if (e.swim.kit.includes(kitId)) return;
    e.swim.kit.push(kitId);
    const u = ensure(e); u.breath = maxBreath(e);
    emit({ type: 'swim_learn', id: e.id, kit: kitId });
  }
  function observe(ev) {
    if (ev.type === 'quest' && ev.kind === 'accept' && R.questKit[ev.quest]) { const e = D.get(ev.id); if (e && e.kind === 'player') learn(e, R.questKit[ev.quest]); return; }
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
    return { can: can(e), under: sub, surf: onSurfaceWater(e), breath: u.breath, max, pct: Math.round((u.breath / max) * 100), low: !!u.low, empty: !!u.empty,
      band, bandName: band ? (R.bands[band] || {}).name || '' : '', air: sub && inAir(e), canRise: sub && band <= 1 && !e.dead && !u.rise, rising: !!u.rise,
      riseLeft: u.rise ? Math.max(0, u.rise - tick()) : 0, dive: sp ? sp.id : null, kit: [...kitOf(e)], found: e.swim ? [...e.swim.found] : [] };
  }

  return { can, maxBreath, under, onSurfaceWater, bandOf, inAir, moveOpts, speedK, handles, interact, dive, rise, tickPlayer, afterDeadTick,
    spawnObjects, observe, learn, restore, saveOf, publicOf, hudOf, spotNear };
}
