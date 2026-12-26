// Mount rules (2026-11-22, D:/LQOnline/mounts/BRIEF.md). Pure (no DOM, no clock, no randomness): the data arrives as
// content.mounts and the summons as content.abilities (src/data/mounts.js via src/data/maps/index.js buildContent).
//
// Riding is an aura: the summon (a 1.5 s cast, `requires: { outOfCombat, rideable }`) puts the mount's riding aura on
// the hero (flag 'mounted', a speed mod, no end, broken by damage). Casting it again gets you off (`toggle`).
// Getting off on an attack or a cast is combat.js breakStealth (any action breaks a 'mounted' aura); on a hit, the
// aura's own breakOn 'damage'; at a door (the zone is not open land), on a flight, the Lantern Stone, a gather or craft,
// sitting or death, tickPlayer below.
//
//   const M = createMounts(C)               C: the world's context (state, content, emit, combat, ...)
//   rideable(zone)                          open land? zone.mounts (true | false) wins, else zone.kind 'field' (the default)
//   M.isMountItem(itemId)                   a stable good (items kind 'mount')
//   M.buy(e, def)                           a vendor buy of one (world.js vendorBuy): checks, then teaches the summon
//                                           (a reward mount, content.mounts.rewards, is never sold: 'not_sold')
//   M.grant(e, kind, source)                the reward hook: teach an earned mount (the Vellum Grey) for free; null = taught,
//                                           else 'no_mount' | 'not_reward' | 'source' | 'known' (no level check: the
//                                           caller's own rule is the gate). grantRewardMount(C, e, kind, source) below
//                                           is the same call for a caller that holds the world's context
//   M.command(e, cmd)                       'mount' { kind? }: on your mount, get off; else summon `kind` (or your pick)
//   M.mountOf(e)                            the kind ridden, or null
//   M.dismount(e, reason)                   get off now (emits aura_remove and `dismount { id, kind, reason }`)
//   M.tickPlayer(e)                         the door, flight, stone, work, sit and death rules; the pace rule
//   M.bestSpeed(e)                          the fastest owned mount's speed add (content.mounts.pace 'best': every
//                                           mount you own rides at it; 'own': each at its own, the rule before 11/29)
//   M.restore(e, spec) / M.saveOf(e)        save fields: mounts (owned kinds), mountPick; missing = none
//   M.publicOf(e)                           snapshot fields: mount (kind | null), mounts (owned)
//
// Events: mount_learn { id, kind, name, ability, source? (a reward: its source) }, mount_fail { id, reason: none | known | level | combat | indoors | water | needs_water },
// dismount { id, kind, reason: cancel | action | damage | indoors | flight | cast | sit | dead | land }.
//
// The medium (Under the Water slice 2, BACKLOG 228; only with ?underwater=1): a mount kind may say `medium: 'water'` (the
// Reef Seahorse). A water mount rides only in water (C.swim.inWater: deep water on top, or under it) and is off at the shore
// (`dismount` reason 'land'); a land mount is as before (the swim rules take it off at the water's edge). Z (the horseshoe)
// summons a mount of the medium you are in, and the pace rule runs separately for each medium. With no swim rules (the
// flag off) every mount is a land mount and everything here is as it was.

export const MOUNT_FLAG = 'mounted';         // the riding aura's flag (src/data/mounts.js MOUNT_FLAG says the same)

/** Is a zone open land a hero may ride on? The zone flag `mounts` wins; otherwise any 'field' zone (the world, the
 *  Rootbound, later realms) is, and a dungeon, cave or interior is not. */
export function rideable(zone) {
  if (!zone) return false;
  if (zone.mounts != null) return !!zone.mounts;
  return (zone.kind || 'field') === 'field';
}

export function createMounts(C) {
  const { content, emit } = C;
  const MT = content.mounts || null;
  const kinds = (MT && MT.kinds) || {};
  const FLAG = (MT && MT.flag) || MOUNT_FLAG;
  const mountAura = (e) => (e.auras || []).find((a) => a.def && a.def.flags && a.def.flags.includes(FLAG)) || null;
  const owned = (e) => (MT ? MT.order.filter((k) => (e.known || []).includes(kinds[k].ability)) : []);
  // the pace rule (content.mounts.pace 'best', the Courser brief's decision 1): you ride at the speed of the fastest
  // mount you own. The riding aura's def is swapped for a copy with that speed (one per summon and speed, cached).
  const BEST = !!(MT && MT.pace === 'best');
  const paced = new Map();
  const speedOfDef = (def) => { const m = (def.mods || []).find((x) => x.stat === 'speed'); return m ? m.add || 0 : 0; };
  const mediumOf = (k) => (kinds[k] && kinds[k].medium) || 'land';
  const hereMedium = (e) => (C.swim && C.swim.inWater && C.swim.inWater(e) ? 'water' : 'land');
  function bestSpeed(e, medium = 'land') { let s = 0; for (const k of owned(e)) if (mediumOf(k) === medium) s = Math.max(s, kinds[k].speed || 0); return s; }
  function pace(e, a) {
    const want = bestSpeed(e, mediumOf(a.def.mount || (MT && MT.byAbility[a.id])));
    if (!(want > speedOfDef(a.def))) return;
    const key = `${a.id}@${want}`;
    let def = paced.get(key);
    if (!def) {
      def = Object.freeze({ ...a.def, mods: Object.freeze((a.def.mods || []).map((m) => (m.stat === 'speed' ? Object.freeze({ ...m, add: want }) : m))), paced: want });
      paced.set(key, def);
    }
    a.def = def;
  }

  function isMountItem(id) { return !!(MT && MT.byItem[id]); }
  function mountOf(e) { const a = mountAura(e); return a ? (a.def.mount || (MT && MT.byAbility[a.id]) || null) : null; }

  function learn(e, k, source = null) {
    const m = kinds[k];
    if (!m) return false;
    // the first mount goes on the bar like a skill; later ones wait in the spare skills (Z rides the last one bought)
    const another = (e.bar || []).some((x) => x && MT.byAbility[x]);
    if (C.prog && !another) C.prog.learn(e, m.ability);
    else {
      if (!(e.known || []).includes(m.ability)) (e.known = e.known || []).push(m.ability);
      if (Array.isArray(e.barOff) && !e.barOff.includes(m.ability)) e.barOff.push(m.ability);
    }
    e.mountPick = k;
    emit({ type: 'mount_learn', id: e.id, kind: k, name: m.name, ability: m.ability, ...(source ? { source } : {}) });
    return true;
  }
  const rewardOf = (k) => (MT && MT.rewards && MT.rewards[k]) || null;

  /** A vendor buy (world.js has checked the range, the stock entry and the gold): returns a fail reason or null. */
  function buy(e, def) {
    const k = MT && MT.byItem[def.id];
    if (!k) return 'no_item';
    if (rewardOf(k)) return 'not_sold';                                      // earned, never bought
    if ((e.known || []).includes(kinds[k].ability)) return 'known';
    if ((def.reqLevel || 1) > (e.level || 1)) return 'level';
    learn(e, k);
    return null;
  }

  /** The reward hook (stage 4, brief decision 9): the scriptorium chain's last quest ("A Page With Your Name", Wave B)
   *  and Renown Standing 3 (lane s4sys) each call grant(e, 'vellum_grey', <its source>); whichever comes first teaches
   *  it, the second is a quiet 'known'. Per hero (e.known and the save's mounts list, as a bought mount). */
  function grant(e, kind, source) {
    const r = rewardOf(kind);
    if (!kinds[kind]) return 'no_mount';
    if (!r) return 'not_reward';                                             // a stable mount is bought, never handed out
    if (!r.sources.includes(source)) return 'source';
    if ((e.known || []).includes(kinds[kind].ability)) return 'known';
    learn(e, kind, source);
    return null;
  }

  function dismount(e, reason) {
    const a = mountAura(e);
    if (!a) return false;
    const k = mountOf(e);
    if (C.combat) C.combat.removeAura(e, a, reason === 'cancel' ? 'cancel' : 'break');
    else e.auras.splice(e.auras.indexOf(a), 1);
    emit({ type: 'dismount', id: e.id, kind: k, reason });
    return true;
  }

  function command(e, cmd) {
    const fail = (reason) => { emit({ type: 'mount_fail', id: e.id, reason }); return false; };
    if (!MT || !C.combat) return fail('none');
    if (mountOf(e)) return dismount(e, 'cancel');
    const here = hereMedium(e);
    const have = owned(e).filter((k) => mediumOf(k) === here);           // the medium: a water mount in water, a land one on land
    if (!have.length) return fail(here === 'water' ? 'water' : owned(e).length ? 'needs_water' : 'none');   // only a water mount: not on land
    const want = cmd && cmd.kind && have.includes(cmd.kind) ? cmd.kind : have.includes(e.mountPick) ? e.mountPick : have[have.length - 1];
    if (e.inCombat) return fail('combat');
    if (here === 'land' && !rideable(C.zoneOf(e))) return fail('indoors');
    e.mountPick = want;
    return C.combat.cast(e, { t: 'cast', ability: kinds[want].ability });
  }

  function tickPlayer(e) {
    if (!MT) return;
    // a summon finishing: remember the pick (Z summons the last one ridden)
    const k = mountOf(e);
    if (!k) return;
    if (e.mountPick !== k) e.mountPick = k;
    if (BEST) pace(e, mountAura(e));                                        // before this tick's move reads the speed
    if (e.dead) return void dismount(e, 'dead');
    if (mediumOf(k) === 'water') { if (hereMedium(e) !== 'water') return void dismount(e, 'land'); }   // a water mount: off at the shore
    else if (!rideable(C.zoneOf(e))) return void dismount(e, 'indoors');    // through a door: off at the step
    if (e.flight) return void dismount(e, 'flight');
    if (e.hearth || e.work || (e.cast && !(MT.byAbility[e.cast.ability]))) return void dismount(e, 'cast');
    if (e.sitting) return void dismount(e, 'sit');
  }

  function restore(e, spec) {
    if (!MT || !spec) return;
    const list = Array.isArray(spec.mounts) ? spec.mounts.filter((k) => kinds[k]) : [];
    for (const k of list) if (!(e.known || []).includes(kinds[k].ability)) { e.known.push(kinds[k].ability); }
    if (spec.mountPick && kinds[spec.mountPick]) e.mountPick = spec.mountPick;
  }
  function saveOf(e) {
    const list = owned(e);
    return list.length ? { mounts: list, ...(e.mountPick ? { mountPick: e.mountPick } : {}) } : {};
  }
  function publicOf(e) {
    const list = owned(e);
    return { mount: mountOf(e), ...(list.length ? { mounts: list } : {}) };
  }

  return { isMountItem, mountOf, buy, grant, command, dismount, tickPlayer, restore, saveOf, publicOf, owned, rideable, bestSpeed, mediumOf };
}

/** The reward hook for a caller that holds the world's context C (C.mounts is createMounts(C); a world without combat
 *  has none): grantRewardMount(C, e, 'vellum_grey', 'scriptorium_chain' | 'renown_standing'). Returns null when taught,
 *  else the reason (M.grant's, or 'no_mounts' when the world has no mount rules). */
export function grantRewardMount(C, e, kind, source) {
  if (!C || !C.mounts || !e) return 'no_mounts';
  return C.mounts.grant(e, kind, source);
}
