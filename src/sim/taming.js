// Taming in the sim (slice 1, BACKLOG 171; data src/data/taming.js). The tables arrive as content.taming ONLY with
// ?tame=1 (applyTaming); without them every hook here is a no-op and Beast Bond is in no ability table, so the flag off
// is today's game. src/sim/scripts.js calls the hooks; src/sim/combat.js asks bondDef for the bonded beast's summon.
//
//   T.canTame(e, m)             null when the hero could calm this wild foe now, else a reason ('bond_hp', ...)
//   T.castSpecial(e, ab, cmd)   Beast Bond: refuse with a reason, or ask before a second beast ('bond_ask')
//   T.castTimeMul(e, ab)        the 3 s calm only on a foe that can be bonded; calling your beast is instant
//   T.castStart(e, ab)          the calm starts on the wild beast (a stun that a hit breaks)
//   T.beforeFire(e, ab, ctx)    the calm held: the bond. Otherwise: call, send away, or nothing; the shared slot
//   T.playerTick(e)             a calm that broke (moved, hit, gone): the 20 s cooldown
//   T.bondDef(owner, def)       the summon built from the hero's bonded beast (combat.js summon and keepPet, every tick)
//   T.rename(e, name)           a name from the list (the `companion_name` command)
//   cleanCompanion(raw)         a save's `companion` field, kept as stored when its shape is sane, else null
import { ticks as T } from './data.js';
import { distPx } from './geom.js';

const ID_RE = /^[a-z][a-z0-9_]{0,39}$/;
/** A save's companion field: { mob, kind, name } of short plain strings, else null. An unknown mob or kind is kept (a newer
 *  build may know it) and plays as the default wolf. Works with the flag off too, so the field is never lost. */
export function cleanCompanion(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { mob, kind, name } = raw;
  if (typeof mob !== 'string' || !ID_RE.test(mob) || typeof kind !== 'string' || !ID_RE.test(kind)) return null;
  if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z '-]{0,15}$/.test(name)) return null;
  return { mob, kind, name };
}

export function createTaming(C) {
  const TM = C.content.taming || null;
  const { state, emit } = C;
  const K = () => C.combat;
  const now = () => state.tick;
  const get = (id) => C.get(id);
  if (!TM) {
    const off = () => null;
    return { on: false, canTame: () => 'bond_kind', castSpecial: off, castTimeMul: () => 1, castStart() {}, beforeFire() {}, playerTick() {}, bondDef: (o, d) => d, rename: () => false };
  }
  const I = TM.ids, R = TM.rules;
  const mine = (e, id) => state.ents.filter((o) => o.kind === 'object' && o.obj && o.owner === e.id && o.obj.def.id === id);
  const calmOn = (m) => (m.auras || []).find((a) => a.id === I.calm) || null;

  /** Why this foe cannot be calmed by this hero now (null: it can). */
  function canTame(e, m) {
    if (!m || m.kind !== 'mob' || m.dead) return 'bond_none';
    const t = (C.content.mobs || {})[m.template] || {};
    const kind = Object.hasOwn(TM.tameable, m.template) ? TM.tameable[m.template] : null;
    if (!kind || t.family !== 'beast' || !Object.hasOwn(TM.kinds, kind)) return 'bond_kind';
    const z = (C.content.zones || {})[m.zone] || {};
    if (z.kind !== 'field' || m.zone !== e.zone) return 'bond_place';
    const sp = m.spawn || {};
    if (t.rare || t.boss || t.elite || (m.mob && m.mob.elite) || (t.kind !== 'normal' && t.kind !== 'weak') || sp.temporary || sp.noRespawn || m.charmedBy != null || m.faction !== 'hostile') return 'bond_rank';
    if (m.level > e.level) return 'bond_level';
    if (m.calmBy != null && m.calmBy !== e.id) return 'bond_busy';
    if (distPx(e, m) > R.calmRange) return 'bond_range';
    if (m.hp > m.hpMax * R.hpBelow) return 'bond_hp';
    return null;
  }
  const targetOf = (e) => (e.target != null ? get(e.target) : null);
  /** The wild foe Beast Bond would calm now, or null (then the press calls, sends away or is refused). */
  const bondTarget = (e) => { const m = targetOf(e); return m && !canTame(e, m) ? m : null; };

  function castSpecial(e, ab, cmd) {
    if (ab.id !== I.skill || e.kind !== 'player') return null;
    const m = bondTarget(e);
    if (m) {
      if ((e.cd.b2_calm || 0) > now()) return { fail: 'bond_wait' };
      if (e.companion && !cmd.bondOk) return { fail: 'bond_ask' };   // the HUD asks "Send Fern home and bond with this one?", then sends bondOk
      return null;
    }
    if (e.companion) return null;   // call, send away or nothing (beforeFire)
    const t = targetOf(e);
    return { fail: t && t.kind === 'mob' && !t.dead ? canTame(e, t) || 'bond_none' : 'bond_none' };
  }
  function castTimeMul(e, ab) { return ab.id === I.skill && !bondTarget(e) ? 0 : 1; }
  function castStart(e, ab) {
    if (ab.id !== I.skill) return;
    const m = bondTarget(e);
    if (!m) return;
    m.calmBy = e.id;
    K().applyAura(e, m, TM.calm, { abId: I.skill });
    e.bondCalm = { target: m.id, at: now() };
    emit({ type: 'b2_proc', id: e.id, what: 'calm_start', target: m.id });
  }
  function endCalm(e, m) {
    if (m) { delete m.calmBy; const a = calmOn(m); if (a) K().removeAura(m, a, 'cancel'); }
    delete e.bondCalm;
  }
  function failCalm(e, why) {
    const m = e.bondCalm ? get(e.bondCalm.target) : null;
    endCalm(e, m);
    e.cd.b2_calm = now() + T(R.failCooldown);
    emit({ type: 'tame_fail', id: e.id, target: m ? m.id : null, why });
  }
  function playerTick(e) {
    if (!e.bondCalm) return;
    const casting = e.cast && e.cast.ability === I.skill;
    if (!casting) return failCalm(e, 'cast');      // moved, stunned, interrupted, logged out of the cast
    const m = get(e.bondCalm.target);
    if (!m || m.dead || m.zone !== e.zone || !calmOn(m)) { K().cancelCast(e, 'interrupt'); return failCalm(e, m && !m.dead ? 'hit' : 'gone'); }
  }

  /** The wild one leaves its camp like a kill: dead with its respawn timer (the camp refills), the tamer's and the party's
   *  quests and XP count it, no loot (world.js killCreditFor reads m.tamedBy), no corpse (no 'death' event, so nothing is
   *  drawn and nothing can be skinned). */
  function leave(m, e) {
    m.tamedBy = e.id;
    if (!m.tagger) m.tagger = e.id;
    m.dead = true; m.hp = 0;
    K().cancelCast(m, 'death');
    m.forced = null; m.mx = 0; m.my = 0; m.autoOn = false;
    for (const a of [...m.auras]) K().removeAura(m, a, 'death');
    delete m.calmBy;
    for (const u of state.ents) {
      if (u.combo && u.combo.target === m.id) u.combo = null;
      if (u.kind === 'mob' && u.threat && u.threat[m.id] != null) delete u.threat[m.id];
      if (u.kind === 'player' && u.target === m.id) { u.target = null; u.autoOn = false; }
    }
    if (state.prof) { state.prof.skinned = state.prof.skinned || []; state.prof.skinned.push(m.id); }
    emit({ type: 'tamed', id: m.id, by: e.id, template: m.template, zone: m.zone });
    C.onDeath(m, e);
    delete m.tamedBy;
  }
  const defaultName = (m) => TM.names[(m.id * 7 + (m.template || '').length) % TM.names.length];
  function bond(e, m) {
    const old = e.companion ? e.companion.name : null;
    for (const o of [...mine(e, I.beast), ...mine(e, I.bird)]) K().despawnObject(o, 'home');   // one place: the new friend, the bird and the old beast go home
    e.companion = { mob: m.template, kind: TM.tameable[m.template], name: defaultName(m) };
    endCalm(e, m);
    leave(m, e);
    const ab = C.data.ability(e, I.skill);
    const f = ab && (ab.effects || []).find((x) => x && x.type === 'summon' && x.object && x.object.bond);
    if (f) K().summon(e, f.object, { abId: I.skill });
    emit({ type: 'tame', id: e.id, mob: m.template, kind: e.companion.kind, name: e.companion.name, sent: old });
  }
  function beforeFire(e, ab, t, ctx) {
    if (e.kind !== 'player') return;
    // the shared place (taming_report decision 2): the Sand Kestrel's call sends the bonded beast home
    if (ab.id === I.kestrel) { if (!mine(e, I.bird).length) for (const o of mine(e, I.beast)) K().despawnObject(o, 'home'); return; }
    if (ab.id !== I.skill) return;
    if (e.bondCalm) {
      ctx.skip = true;
      const m = get(e.bondCalm.target);
      if (m && !m.dead && calmOn(m) && m.calmBy === e.id) bond(e, m);
      else failCalm(e, 'gone');
      return;
    }
    const out = mine(e, I.beast);
    if (!out.length) { for (const o of mine(e, I.bird)) K().despawnObject(o, 'home'); return; }   // the call runs: the bird goes home first
    ctx.skip = true;
    const dt = targetOf(e);
    const foe = !!(dt && !dt.dead && K().isHostile(e, dt));
    if (!e.inCombat && !foe && now() >= out[0].obj.armAt + T(3)) for (const o of out) K().despawnObject(o, 'dismissed');   // out of combat, no foe: it leaves (not in its first 3 s)
  }
  /** The summon for the hero's bonded beast: its kind's numbers, its name and its look (the wild foe's own body). */
  function bondDef(owner, def) {
    const c = owner && owner.companion;
    const kind = c && Object.hasOwn(TM.kinds, c.kind) ? c.kind : TM.defaultKind;
    const look = c && Object.hasOwn(C.content.mobs || {}, c.mob) ? c.mob : TM.defaultLook;
    return { ...def, name: c ? c.name : def.name, beast: look, pet: TM.kinds[kind].pet };
  }
  function rename(e, name) {
    if (!e.companion || typeof name !== 'string' || !TM.names.includes(name)) return false;
    e.companion = { ...e.companion, name };
    for (const o of mine(e, I.beast)) o.name = name;
    emit({ type: 'companion_name', id: e.id, name });
    return true;
  }
  return { on: true, canTame, castSpecial, castTimeMul, castStart, beforeFire, playerTick, bondDef, rename };
}
