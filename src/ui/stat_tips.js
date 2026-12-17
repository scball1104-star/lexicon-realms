// What each line of the Character sheet does for THIS hero (backlog 178; a player, 2026-12-17: "hover help for stats").
//
// Every number is worked out when the tip is drawn, from the tables the sim itself reads (src/data/classes.js,
// progression.js, hittable.js, abilities.js) and the hero's own live stats, so a tuning change shows here by itself.
// The formulas are those of src/sim/stats.js recalcPlayer and src/sim/combat.js (swing, regen, avoidTable, dealDamage,
// heal). qa/tests/stat_tips.test.mjs holds each number against the running sim for all five classes.
//
//   statTip(key, m) -> a tooltip { title, right, body } or null      key: sta str agi int spi armor health res ap sp crit
//   statRegion(ctx, env, m, st, regions, key, rect)                  one row's hover (PC) or tap (phone)
//   statCard(ctx, env, m, st, regions, itemCard, x, y)               the phone's pinned card, with Next
import { CLASSES } from '../data/classes.js';
import { PROGRESSION } from '../data/progression.js';
import { HIT_TABLE } from '../data/hittable.js';
import { ABILITIES } from '../data/abilities.js';
import { B2_ABILITIES } from '../data/builds2.js';
import { liveStats, resourceWord } from './gamedata.js';

export const STAT_KEYS = ['sta', 'str', 'agi', 'int', 'spi', 'armor', 'health', 'res', 'ap', 'sp', 'crit'];
const NAME = { sta: 'Stamina', str: 'Strength', agi: 'Agility', int: 'Intellect', spi: 'Spirit', armor: 'Armor', health: 'Health', ap: 'Attack power', sp: 'Spell power', crit: 'Crit' };
/** A number as people write it: whole, or one decimal when it needs it. */
const n1 = (v) => { const r = Math.round(v * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1); };
const pct = (v) => `${n1(v * 100)}%`;
const an = (word) => `${/^[AEIOU]/.test(word) ? 'an' : 'a'} ${word}`;

const spUse = new Map();
/** The class's first skill that grows with spell power: { name, k } (k: the share of spell power its first such effect adds
 *  each time it lands), or null when no skill of the class uses it. */
export function spellPowerSkill(cls) {
  if (spUse.has(cls)) return spUse.get(cls);
  const find = (o) => {
    if (!o || typeof o !== 'object') return null;
    if (o.coef && o.coef.stat === 'sp') return { k: o.coef.k, periodic: !!(o.period || o.periodic), heal: o.type === 'heal' };
    for (const v of Object.values(o)) { const f = find(v); if (f) return f; }
    return null;
  };
  const own = (CLASSES[cls] || { abilities: [] }).abilities.map((a) => a.id);
  const all = [...own, ...Object.keys({ ...ABILITIES, ...B2_ABILITIES }).filter((id) => id.startsWith(`${cls}_`) && !own.includes(id))];
  let out = null;
  for (const id of all) { const a = ABILITIES[id] || B2_ABILITIES[id], f = a && find(a); if (f) { out = { ...f, name: a.name }; break; } }
  spUse.set(cls, out);
  return out;
}

/** The share of a physical hit that `armor` stops against a foe of level L (combat.js armorOf). */
export function armorCut(armor, L) {
  const A = PROGRESSION.combat.armor;
  return armor > 0 ? Math.min(A.cap, armor / (armor + A.perLevel * L + A.flat)) : 0;
}

/** The numbers behind the tips (tests compare these with the sim). */
export function statNumbers(m) {
  const p = m.player, c = CLASSES[p.cls], s = m.stats, d = (s && s.derived) || p.derived;
  if (!c || !s || !d) return null;
  const r = c.resource, mana = r.kind === 'mana';
  const hpBase = c.hpPerSta * s.sta + c.base.hp, hpMul = p.hpMax / hpBase;        // food, words and talents that raise Health
  const gearMana = Object.values(m.equip || {}).reduce((t, it) => t + ((it && it.stats && it.stats.mana) || 0), 0);
  const max = p.res ? p.res.max : 0;
  const manaMul = mana ? max / (r.maxBase + r.maxPerInt * s.int + gearMana) : 1;
  const apStat = c.apPerAgi ? 'agi' : 'str', apPer = c.apPerAgi || c.apPerStr || 0;
  const lv = liveStats(m);
  return {
    hpPerSta: c.hpPerSta * hpMul, hpFromSta: Math.round(c.hpPerSta * s.sta * hpMul), apStat, apPer, apFrom: apPer * s[apStat],
    manaPerInt: mana ? r.maxPerInt * manaMul : 0, manaFromInt: mana ? Math.round(r.maxPerInt * s.int * manaMul) : 0, spPerInt: c.spPerInt || 0, spFromInt: (c.spPerInt || 0) * s.int,
    regenFight: mana ? r.regenPerSpi * s.spi : r.regen || 0, regenRest: mana ? r.regenPerSpi * s.spi * r.regenOocMult : r.regen || 0,
    dodge: HIT_TABLE.heroDodge.base + HIT_TABLE.heroDodge.perAgi * s.agi, dodgeFromAgi: HIT_TABLE.heroDodge.perAgi * s.agi,
    armorCut: armorCut(s.armor || 0, p.level), apPerSec: (d.ap || 0) / 14, speed: lv.weapon ? lv.weapon.speed : 0, apPerSwing: lv.weapon ? (lv.weapon.speed * (d.ap || 0)) / 14 : 0,
    spSkill: spellPowerSkill(p.cls), crit: d.crit || 0, critBase: c.critBase || 0.05, critMult: PROGRESSION.combat.critMult,
  };
}

export function statTip(key, m) {
  const N = m && m.player ? statNumbers(m) : null;
  if (!N) return null;
  const p = m.player, s = m.stats, d = s.derived || p.derived, c = CLASSES[p.cls], r = c.resource, who = c.name, uses = resourceWord(r.kind);
  const tip = (body, right) => ({ title: NAME[key] || uses, right: String(right), body });
  const none = (why) => tip(`Does nothing for ${an(who)}. ${why}`, s[key] ?? d[key]);
  const apLine = () => `Each point gives ${n1(N.apPer)} Attack power, so your ${s[N.apStat]} give ${n1(N.apFrom)}.`;
  switch (key) {
    case 'sta': return tip(`Each point gives ${n1(N.hpPerSta)} Health. Your ${s.sta} give ${N.hpFromSta} of your ${p.hpMax}.`, s.sta);
    case 'str': return N.apStat === 'str' ? tip(`Your weapon hits harder. ${apLine()}`, s.str) : none('Your Attack power comes from Agility.');
    case 'agi': {
      const dodge = `You dodge ${pct(N.dodge)} of blows and shots from the front, ${pct(N.dodgeFromAgi)} of it from Agility.`;
      return tip(N.apStat === 'agi' ? `${apLine()} ${dodge}` : `${dodge} It does not make ${an(who)} hit harder.`, s.agi);
    }
    case 'int': return N.manaPerInt ? tip(`Each point gives ${n1(N.manaPerInt)} Mana${N.spPerInt ? ` and ${n1(N.spPerInt)} Spell power` : ''}. Your ${s.int} give ${N.manaFromInt} Mana${N.spPerInt ? ` and ${n1(N.spFromInt)} Spell power` : ''}.`, s.int)
      : none(`It only gives Mana and Spell power, and you fight with ${uses} and your weapon.`);
    case 'spi': return r.kind === 'mana' ? tip(`Brings your Mana back. Your ${s.spi} return ${n1(N.regenFight)} a second in a fight and ${n1(N.regenRest)} a second out of one.`, s.spi)
      : none(`It only brings back Mana, and you use ${uses}.`);
    case 'armor': return tip(`Blows and shots from a foe of your level hurt ${pct(N.armorCut)} less. Spells go through it unless a talent says they do not.`, s.armor ?? 0);
    case 'health': return tip(`How much damage you can take before you fall. ${N.hpFromSta} come from Stamina and ${p.hpMax - N.hpFromSta} from your class and bonuses; sitting out of a fight brings back ${pct(PROGRESSION.rest.sitPct)} a second.`, `${p.hp}/${p.hpMax}`);
    case 'res': {
      const right = p.res ? `${Math.floor(p.res.cur)}/${p.res.max}` : '';
      if (r.kind === 'mana') return tip(`Pays for your spells. ${N.manaFromInt} of your ${p.res.max} come from Intellect, and Spirit brings it back.`, right);
      if (r.kind === 'focus') return tip(`Pays for your skills. ${n1(r.regen)} come back every second, in a fight or out, so an empty bar is full in ${n1(p.res.max / r.regen)} seconds.`, right);
      return tip(`Pays for your skills and fades after a fight. A fight starts you with ${r.combatStart}; each weapon swing that lands gives about ${r.onHitDealt}, each hit you take ${r.onHitTaken} and each one you block ${r.onBlock} more.`, right);
    }
    case 'ap': return tip(`Adds ${n1(N.apPerSec)} damage a second to your weapon swings${N.apPerSwing ? `, ${n1(N.apPerSwing)} on each` : ''}. ${N.apStat === 'agi' ? 'Agility' : 'Strength'} gives it, and skills that hit with your weapon use it too.`, d.ap ?? 0);
    case 'sp': {
      const k = N.spSkill;
      if (!k) return none('None of your skills use it.');
      return tip(`Makes your spells stronger, each by its own share: your ${n1(d.sp || 0)} add ${n1(k.k * (d.sp || 0))} ${k.heal ? 'healing' : 'damage'} to ${k.name}${k.periodic ? ' each time it ticks' : ''}. It comes from Intellect and some gear.`, d.sp ?? 0);
    }
    case 'crit': {
      const gear = N.crit - N.critBase, healer = [...c.abilities].some((a) => ((ABILITIES[a.id] || {}).effects || []).some((e) => e.type === 'heal'));
      return tip(`${pct(N.crit)} of your hits${healer ? ' and heals' : ''} do ${n1(N.critMult)} times as much. ${gear > 0.0004 ? `${pct(N.critBase)} comes with your class and ${pct(gear)} from gear.` : 'It all comes with your class so far; gear can add more.'}`, pct(N.crit));
    }
    default: return null;
  }
}

/** One row of the sheet: hover shows the tip on a PC; on a phone a tap pins its card (a second tap puts it away). */
export function statRegion(ctx, env, m, st, regions, key, rect) {
  const tip = statTip(key, m);
  if (!tip) return;
  const touch = !!env.L.touch, on = st.itemPick && st.itemPick.kind === 'stat' && st.itemPick.key === key;
  if (on) env.g.outline(ctx, rect.x, rect.y, rect.x + rect.w - 1, rect.y + rect.h - 1, '#c8922e');
  regions.push({ rect, kind: 'stat', label: `stat:${key}`, tip, on: () => { if (touch) st.itemPick = on ? null : { kind: 'stat', key, id: key }; } });
}

/** The pinned card beside the sheet (phone). Its rows are thin there, so Next walks through them. */
export function statCard(ctx, env, m, st, regions, itemCard, x, y) {
  const pick = st.itemPick;
  if (!env.L.touch || !pick || pick.kind !== 'stat') return;
  const tip = statTip(pick.key, m);
  if (!tip) { st.itemPick = null; return; }
  const next = STAT_KEYS[(STAT_KEYS.indexOf(pick.key) + 1) % STAT_KEYS.length];
  itemCard(ctx, env, st, regions, tip, x, y, 'Next', () => { st.itemPick = { kind: 'stat', key: next, id: next }; });
}
