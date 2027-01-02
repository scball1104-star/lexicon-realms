// Content layer for combat: ability lookup, talent ranks -> mods / procs / scripts / ability patches. Pure.
//
// Nothing here is stored in world state; caches are keyed by an entity's talent signature, so they never change the
// state hash. Ability patches (talent `modAbility`) produce an "effective" ability: a deep copy of the data with the
// talent edits applied (CONTRACTS 7.2, 5.8).
import { TICK_HZ } from './constants.js';
import { applyLinks } from './links.js';
import { speciesTraitMods, speciesIdOf } from './species.js';   // species slice 1 (?species=1 only; none: no-op)

export const ticks = (sec) => Math.round((sec || 0) * TICK_HZ);
export const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function createData(content) {
  // Builds 2 (src/data/builds2.js): its new skills join the table only when the flag is on, so the live game cannot learn them
  const b2 = content.builds2 || null;
  const b2On = !!(b2 && content.progression && content.progression.builds2 && content.progression.builds2.enabled);
  const abilities = { ...(content.mobAbilities || {}), ...(content.abilities || {}), ...(b2On ? b2.abilities || {} : {}) };
  const classes = content.classes || {};
  const talentTrees = content.talents || {};
  const talentIndex = {};
  for (const [cls, tree] of Object.entries(talentTrees)) for (const t of Object.values(tree.talents)) talentIndex[t.id] = { ...t, cls };
  // Builds 2 track nodes: their own index (ids start b2_), read from e.build.ranks when the hero runs Builds 2 (e.b2)
  const b2Index = {};
  if (b2) for (const [cls, c] of Object.entries(b2.classes || {})) for (const n of Object.values(c.nodes || {})) b2Index[n.id] = { ...n, cls };
  const cache = new Map();          // entity id -> { key, mods, procs, scripts, patches, eff: {} }
  // skill link slots (?links=1, src/data/link_slots.js): content.linkSlots only with the flag. A slotted link is a link
  // passive the hero holds while its slot is open (level) and it is one of the class's; flag off, build.links is ignored
  const LS = content.linkSlots || null;
  function linksSlotted(e) {
    if (!LS || !e.b2 || !e.build || !Array.isArray(e.build.links)) return [];
    const out = [], mine = LS.byClass[e.cls] || [];
    e.build.links.forEach((id, i) => {
      if (typeof id === 'string' && LS.levels[i] != null && e.level >= LS.levels[i] && mine.includes(id) && passiveIds.has(id) && !out.includes(id)) out.push(id);
    });
    return out;
  }
  // Epithets (?calling=1, src/data/callings.js): the hero's chosen one (its class, from level 40) and its node ranks. Kept
  // apart from build.ranks so a flag-off game never drops them; with the flag off content.callings is absent and none apply
  const CL = content.callings || null;
  function callingOf(e) {
    if (!CL || !e.b2 || !e.build || typeof e.build.calling !== 'string') return null;
    const c = CL.byId[e.build.calling];
    return c && c.cls === e.cls && e.level >= CL.level ? c : null;
  }
  function callingRanked(e) {
    const c = callingOf(e);
    if (!c) return [];
    const r = e.build.callingRanks || {}, out = [];
    for (const id of c.nodes) { const n = CL.nodes[id]; if (r[id] > 0) out.push([n, Math.min(r[id] | 0, n.maxRanks)]); }
    return out;
  }

  function talentKey(e) {
    const t = e.talents || {};
    let key = Object.keys(t).sort().map((k) => `${k}:${t[k]}`).join(',');
    if (e.sets) key += `|sets|${Object.keys(e.sets).sort().map((k) => `${k}:${e.sets[k]}`).join(',')}`;   // set bonuses (dungeons)
    if (e.powers && e.powers.length) key += `|pw|${e.powers.join(',')}`;   // legendary powers that change a skill (modAbility)
    const pas = passivesKnown(e);
    if (pas.length) key += `|pas|${pas.join(',')}`;
    if (content.species) key += `|sp|${speciesIdOf(content, e)}`;   // species slice 1: the one-time card can change it in the world
    // skill link slots: the links in force (slot order, after the level gates). The report's trap: without this a swapped
    // link kept the old skill numbers (the cache saw the same key), silently
    if (LS) key += `|lk|${linksSlotted(e).join(',')}`;
    if (CL) { const c = callingOf(e); key += `|cl|${c ? `${c.id}:${callingRanked(e).map(([n, r]) => `${n.id}:${r}`).join(',')}` : ''}`; }   // Epithets
    if (!e.b2 || !e.build) return key;
    const r = e.build.ranks || {};
    return `${key}|b2|${Object.keys(r).sort().map((k) => `${k}:${r[k]}`).join(',')}`;
  }
  // passive skills (the cap 30 level 25 picks, src/data/builds2_cap30.js): known = on; never on the bar, never cast
  const passiveIds = new Set(Object.keys(abilities).filter((id) => abilities[id] && abilities[id].passive && typeof abilities[id].passive === 'object'));
  function passivesKnown(e) { return passiveIds.size && e.known ? e.known.filter((id) => passiveIds.has(id)).sort() : []; }
  /** Every (node, rank) that applies to `e`: today's talents, plus the Builds 2 ranks when the hero runs Builds 2. */
  function rankedNodes(e) {
    const out = [];
    for (const [id, r] of Object.entries(e.talents || {})) { const t = talentIndex[id]; if (t && r) out.push([t, r]); }
    if (e.b2 && e.build) for (const [id, r] of Object.entries(e.build.ranks || {})) { const t = b2Index[id]; if (t && r) out.push([t, r]); }
    if (CL) for (const x of callingRanked(e)) out.push(x);   // Epithet nodes (?calling=1): the same engine, links included
    return out;
  }
  function talentInfo(e) {
    const key = talentKey(e);
    let c = cache.get(e.id);
    if (c && c.key === key) return c;
    // links: skill links (src/sim/links.js), applied per skill in abilityOf; linked: skill id -> the link sources that changed it
    c = { key, mods: [], procs: [], scripts: new Set(), patches: {}, eff: {}, grants: [], links: [], linked: {} };
    const ranked = rankedNodes(e);
    const pk = passivesKnown(e);
    for (const id of pk) ranked.push([{ id, byRank: [abilities[id].passive] }, 1]);
    for (const id of linksSlotted(e)) if (!pk.includes(id)) ranked.push([{ id, byRank: [abilities[id].passive] }, 1]);   // link slots (a known one counts once)
    for (const [t, r] of ranked) {
      const id = t.id;
      const fx = t.byRank[Math.min(r, t.byRank.length) - 1];
      if (!fx) continue;
      for (const m of fx.mods || []) c.mods.push({ ...m, src: id });
      for (const p of fx.procs || []) c.procs.push({ ...p, src: id });
      if (fx.script) c.scripts.add(fx.script);
      for (const sc of fx.scripts || []) c.scripts.add(sc);
      if (fx.grant && !c.grants.includes(fx.grant)) c.grants.push(fx.grant);     // Builds 2 +skill nodes (Gate Charge, Vellum Ward, ...)
      for (const p of fx.modAbility || []) (c.patches[p.id] = c.patches[p.id] || []).push(p);
      for (const l of fx.links || []) c.links.push({ ...l, src: id });
    }
    // class passives (class identity pass): every hero of the class has them, talents or not (CLASSES.md strengths table)
    const pas = (classes[e.cls] || {}).passives;
    if (pas) {
      for (const m of pas.mods || []) c.mods.push({ ...m, src: 'class' });
      for (const p of pas.procs || []) c.procs.push({ ...p, src: 'class' });
    }
    for (const m of speciesTraitMods(content, e)) c.mods.push(m);   // species slice 1: the people's traits, src 'species'
    // Builds 2 baseline strengths and weaknesses (BUILDS_2 4.x, e.g. the Mender's healing +10%)
    const base = e.b2 && b2 && b2.classes[e.cls] ? b2.classes[e.cls].baseline : null;
    if (base) {
      for (const m of base.mods || []) c.mods.push({ ...m, src: 'b2_baseline' });
      for (const p of base.procs || []) c.procs.push({ ...p, src: 'b2_baseline' });
    }
    // set bonuses (src/data/items.js SETS and raid RAID_SETS): every threshold met adds its mods, procs and
    // skill patches (modAbility), the same engine legendary powers use
    for (const [sid, n] of Object.entries(e.sets || {})) {
      const s = (content.sets || {})[sid];
      if (!s) continue;
      for (const [need, fx] of Object.entries(s.bonus || {})) {
        if (n < Number(need)) continue;
        for (const m of fx.mods || []) c.mods.push({ ...m, src: `${sid}_${need}` });
        for (const p of fx.procs || []) c.procs.push({ ...p, src: `${sid}_${need}` });
        for (const p of fx.modAbility || []) (c.patches[p.id] = c.patches[p.id] || []).push(p);
        for (const l of fx.links || []) c.links.push({ ...l, src: `${sid}_${need}` });
      }
    }
    // legendary item powers that change a skill (BUILDS_2 6.3): `modAbility` on the worn item's power, class-gated by `cls`
    for (const iid of e.powers || []) {
      const pw = ((content.items || {})[iid] || {}).power;
      if (!pw || !(pw.modAbility || pw.links) || (pw.cls && pw.cls !== e.cls)) continue;
      for (const p of pw.modAbility || []) (c.patches[p.id] = c.patches[p.id] || []).push(p);
      for (const l of pw.links || []) c.links.push({ ...l, src: `power_${pw.id}` });
    }
    cache.set(e.id, c);
    return c;
  }

  /** The ability as this entity casts it (talent patches applied). Mobs and talent-less players get the data itself. */
  function ability(e, id) {
    const base = abilities[id];
    if (!base) return null;
    if (!e || e.kind !== 'player') return base;
    if (e.moveCharges) return moreCharges(e, abilityOf(e, id, base));   // Inscriptions: GO, one more charge on a movement skill
    return abilityOf(e, id, base);
  }
  const moved = new WeakMap();
  function moreCharges(e, ab) {
    if (!ab || !ab.cooldown || !(ab.effects || []).some((f) => f && f.type === 'move')) return ab;
    let m = moved.get(ab);
    if (!m) moved.set(ab, (m = {}));
    if (!m[e.moveCharges]) m[e.moveCharges] = { ...ab, charges: (ab.charges || 1) + e.moveCharges };
    return m[e.moveCharges];
  }
  function abilityOf(e, id, base) {
    const info = talentInfo(e);
    if (!info.patches[id] && !info.links.length) return base;
    if (!info.eff[id]) {
      const a = clone(base);
      // `set` first (talents, then set bonuses, then legendary powers, so a legendary set wins over a set-bonus set:
      // the Tolling Rod stays 5 hammers over Fairbell's 4). Then add / mul / push, so a set or talent add still
      // applies after a legendary set (Struck-Name +1 s Inkwalk on the Cowl's set: 2 is 3 s).
      const list = info.patches[id] || [];
      for (const p of list) if ('set' in p) applyPatch(a, p);
      for (const p of list) if (!('set' in p)) applyPatch(a, p);
      // skill links (src/sim/links.js): read the skill as the patches left it (so a conversion counts), then change it.
      // Their patches join the skill's list (never a `set`, so the training range's replay keeps this order).
      if (info.links.length) {
        const made = applyLinks(a, info.links, { scripts: info.scripts, mods: info.mods, ability: id }, applyPatch);
        if (made.length) { info.patches[id] = list.concat(made); info.linked[id] = [...new Set(made.map((p) => p.src))]; }
      }
      info.eff[id] = a;
    }
    return info.eff[id];
  }

  const hasScript = (e, name) => e.kind === 'player' && talentInfo(e).scripts.has(name);

  /**
   * Skill links: which of the hero's skills a link source (a passive or node id that carries `links`) changes, as if the
   * hero had it on top of today's build (the tooltip's "Works with" line). `with` adds more passives to the trial (a
   * conversion to pair it with). Read-only: a throwaway copy of the hero, forgotten after.
   */
  function linkTargets(e, sourceId, { with: more = [] } = {}) {
    if (!e || e.kind !== 'player') return [];
    const all = [sourceId, ...more], have = (e.build || {}).ranks || {};
    const probe = { ...e, id: `${e.id}#links`, known: [...new Set([...(e.known || []), ...all.filter((x) => !b2Index[x])])] };
    const nodes = all.filter((x) => b2Index[x]);
    if (nodes.length) probe.build = { ...(e.build || {}), ranks: { ...have, ...Object.fromEntries(nodes.map((x) => [x, Math.max(1, have[x] || 0)])) } };
    const out = [];
    try {
      for (const id of e.known || []) {
        const base = abilities[id];
        if (!base || (base.passive && typeof base.passive === 'object')) continue;
        abilityOf(probe, id, base);
        if ((talentInfo(probe).linked[id] || []).includes(sourceId)) out.push(id);
      }
    } finally { cache.delete(probe.id); }
    return out;
  }

  return { abilities, classes, talentTrees, talentIndex, b2Index, b2, b2On, talentInfo, ability, hasScript, linkTargets, linksSlotted, callingOf, callingRanked, forget: (id) => cache.delete(id) };
}

// ------------------------------------------------------------------------------------------- ability patch engine
function resolveSeg(obj, seg) {
  if (seg[0] === '#') {
    if (!Array.isArray(obj)) return undefined;
    const i = obj.findIndex((x) => x && x.key === seg.slice(1));
    return i < 0 ? undefined : i;
  }
  return /^\d+$/.test(seg) ? Number(seg) : seg;
}

function mulDeep(v, k) {
  if (typeof v === 'number') return v * k;
  if (v && typeof v === 'object') { for (const key of Object.keys(v)) if (key !== 'stat') v[key] = mulDeep(v[key], k); }
  return v;
}

export function applyPatch(root, p) {
  const segs = p.path.split('.');
  let obj = root;
  for (let i = 0; i < segs.length - 1; i++) {
    const k = resolveSeg(obj, segs[i]);
    if (k === undefined) return false;
    if (obj[k] == null || typeof obj[k] !== 'object') obj[k] = {};
    obj = obj[k];
  }
  const last = resolveSeg(obj, segs[segs.length - 1]);
  if (last === undefined) return false;
  if ('set' in p) obj[last] = clone(p.set);
  else if ('push' in p) { if (!Array.isArray(obj[last])) obj[last] = []; obj[last].push(clone(p.push)); }
  else if ('add' in p) obj[last] = (typeof obj[last] === 'number' ? obj[last] : 0) + p.add;
  else if ('mul' in p) obj[last] = mulDeep(obj[last] == null ? 0 : obj[last], p.mul);
  return true;
}

/** `{ base, perLevel }` | number | [min, max] (rolled) at a level. */
export function levelValue(v, level, rng) {
  if (v == null) return 0;
  if (typeof v === 'number') return v;
  if (Array.isArray(v)) return rng ? v[0] + rng.next() * (v[1] - v[0]) : (v[0] + v[1]) / 2;
  return (v.base || 0) + (v.perLevel || 0) * level;
}
