// The training range (BACKLOG 166): a sealed sandbox where any class, skill and talent can be tried, with a damage meter,
// a breakdown of every hit and a before / after compare. Pure. No screens here.
//
//   const R = createRange({ content, cls: 'scribe' })      a fresh world of its own: one throwaway hero, target dummies
//   R.cast('scribe_inkbolt'); R.run(10)                     real commands, the real combat code
//   R.fight(30, ['scribe_underline', 'scribe_inkbolt'])     a simple priority rotation
//   R.meter()                                               totals, DPS, per skill, per summon, the DPS trend, crits
//   R.hits()[0].lines                                       how one hit was made, source by source; recompute(lines) = the hit
//   R.setRanks({ node: ranks })                             free respec, by the real talent rules
//   compareTalent({ content, cls, ranks }, { node })        before and after for every skill
//
// Sealed: it makes its own world from read-only content. It takes no save and returns none, and no other world is touched.
// Truthful: nothing here computes damage for the game. C.trace (a few read-only calls in combat.js and stats.js) reports the
// steps the engine took; this file names their sources. The skill's own number is rebuilt from the same data and checked
// against the engine's: any difference is a line of kind 'unattributed', never dropped.
import { createWorld } from './world.js';
import { TICK_HZ, SUB } from './constants.js';
import { levelValue, applyPatch, clone } from './data.js';
import { resolveItem } from './loot.js';
import { fitHands } from './hands.js';
import { distPx, unitTo } from './geom.js';

const ZONE = 'training_range';
const W = 80, H = 40, HX = 30, HY = 20;                 // the arena in tiles, and where the hero stands
const MAX_HITS = 2000;                                  // breakdowns kept (the meter's totals never drop any)
const EPS = 1e-9;
// a packed group, about a tile apart (px from the front one, x away from the hero): the first is the one she aims at
const CLUSTER = [[0, 0], [-4, -15], [-4, 15], [7, -8], [7, 8], [16, -18], [16, 18], [20, 0], [28, -10], [28, 10]];
// What a fight needs from the game's content. Zones, spawns, quests, towns, dungeons and the rest stay out.
const COMBAT_KEYS = ['classes', 'abilities', 'mobAbilities', 'talents', 'builds2', 'progression', 'weaponTypes', 'armorTypes', 'classGear',
  'items', 'rarity', 'affixes', 'sets', 'glyphs', 'hitTable', 'resist', 'bossRules', 'mobs', 'callings'];   // callings: Epithets (?calling=1), absent without the flag

export const LINE_KINDS = Object.freeze(['base', 'flat', 'increased', 'multiplied', 'crit', 'target', 'rounding', 'unattributed']);

/** The hit its lines describe: adds and multiplies in order. */
export function recompute(lines) {
  let v = 0;
  for (const l of lines) v = l.op === 'mul' ? v * l.value : v + l.value;
  return v;
}

function rangeZone() {
  const rows = [];
  for (let y = 0; y < H; y++) rows.push(y === 0 || y === H - 1 ? '#'.repeat(W) : `#${'.'.repeat(W - 2)}#`);
  return { id: ZONE, name: 'Training Range', kind: 'field', w: W, h: H, music: null, lighting: { tint: 'none', dark: 0 }, under: 'grass', legend: { '.': 'grass' },
    ground: rows.map((r) => r.replace(/#/g, '.')), overlays: [], decor: [], overhead: [], collision: rows, joins: [], lanterns: [{ id: 'range_post', x: HX, y: HY }] };
}

/** The sandbox's own content object: the fight's tables by reference (never written), its own zone and foe list. */
export function rangeContent(content) {
  const out = {};
  for (const k of COMBAT_KEYS) if (content[k] !== undefined) out[k] = content[k];
  return { ...out, mobs: { ...(content.mobs || {}) }, npcs: {}, spawns: [], zones: { [ZONE]: rangeZone() }, zoneNames: { [ZONE]: 'Training Range' }, start: { zone: ZONE, x: HX, y: HY } };
}

// ------------------------------------------------------------------------------------------------ names of sources
// A source is { type: 'skill' | 'talent' | 'class' | 'level' | 'gear' | 'buff' | 'target' | 'rule', id, name }.
function sourceNames(C) {
  const D = C.data;
  const title = (id) => String(id).replace(/^(b2|lg|power|minor|affix|warden|mender|scribe|wayfinder|inkblade)_/, '').replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
  const of = (type, id, name) => ({ type, id, name: name || title(id) });
  let powers = null;
  function powerName(id) {
    if (!powers) {
      powers = {};
      for (const it of Object.values(C.content.items || {})) if (it.power) powers[it.power.id] = it.power.name;
      for (const r of Object.values(C.content.rarity || {})) for (const p of Object.values((r && r.minor && r.minor.powers) || {})) powers[p.id] = p.name;
    }
    return powers[id];
  }
  function byId(id) {
    if (id === 'auto') return of('skill', id, 'Auto attack');
    if (id === 'class') return of('class', id, 'Class trait');
    if (id === 'b2_baseline') return of('class', id, 'Class baseline');
    const n = D.b2Index[id] || D.talentIndex[id] || ((C.content.callings || {}).nodes || {})[id];   // an Epithet node too (?calling=1)
    if (n) return of('talent', id, n.name);
    const ab = D.abilities[id];
    if (ab) return of(ab.passive && typeof ab.passive === 'object' ? 'talent' : 'skill', id, ab.name);
    const s = String(id), cut = s.lastIndexOf('_'), set = (C.content.sets || {})[s.slice(0, cut)];
    if (set) return of('gear', id, `${set.name} (${s.slice(cut + 1)} pieces)`);
    const pid = /^(power|minor)_(.*)$/.exec(s);
    return pid ? of('gear', id, powerName(pid[2])) : of('rule', id);
  }
  /** A matched modifier (stats.js mod): kind 'talent' | 'power' | 'minor' | 'aura'. */
  function ofMod(m) {
    if (m.kind === 'talent') return byId(m.ref);
    return m.kind === 'aura' ? of('buff', m.ref.id, m.ref.def.name) : of('gear', m.ref.id, m.ref.name);
  }
  return { byId, ofMod, of };
}

// Where a cast's own multiplier (ctx.mult) can come from: the play rules in scripts.js and scripts_b2.js, by the script's name.
const CAST_MULT = { warden_strike: ['b2_oathbreaker'], warden_shield_bash: ['oathbreaker'], mender_kindle: ['pyre_word'], scribe_inkbolt: ['capital_letter'],
  inkblade_spill: ['last_word'], wayfinder_aimed_shot: ['unseen_road'], wayfinder_quick_shot: ['b2_hunting_spear'] };
// Damage a play rule works out by itself (no skill number behind it): what the rule says.
const RULE_DAMAGE = { b2_unwritten: '1.5 x the spell you stored', b2_spellbreaker: 'The spell you broke', scribe_rewrite: '20% of its max health',
  wayfinder_shared_hunt: 'Half of the shot that set it off' };

// ------------------------------------------------------------------------------------------------ the ledger (C.trace)
function createLedger(C, names, onHit, onFire) {
  const D = C.data;
  let pending = [], recent = [], swung = null;
  const stack = [];
  const infoIndex = new WeakMap();                      // talentInfo -> where every effect and patch comes from
  const split = new WeakMap();                          // e.derived -> { ap: [...], sp: [...] }
  const take = (stat, op) => pending.filter((m) => m.stat === stat && m.m[op] != null);
  const line = (op, kind, name, source, value, extra) => ({ op, kind, name, source, value, ...(extra || {}) });
  const factor = (m) => Math.pow(m.m.mul, m.n);
  const adds = (ms) => ms.map((m) => ({ source: names.ofMod(m), add: m.m.add * m.n }));

  /** effect object -> { ability, path, object } for every skill the hero knows; patch -> its source; script -> its talent. */
  function indexOf(e) {
    const ti = D.talentInfo(e);
    let ix = infoIndex.get(ti);
    if (ix) return ix;
    ix = { fx: new Map(), patch: new Map(), scripts: new Map() };
    infoIndex.set(ti, ix);
    const add = (b, source) => {
      for (const p of b.modAbility || []) ix.patch.set(p, source);
      for (const s of [b.script, ...(b.scripts || [])]) if (s) ix.scripts.set(s, source);
    };
    const ranked = Object.entries(e.talents || {}).map(([id, r]) => [D.talentIndex[id], r]);
    if (e.b2) for (const [id, r] of Object.entries(e.build.ranks)) ranked.push([D.b2Index[id], r]);
    if (e.b2 && C.content.callings) for (const x of D.callingRanked(e)) ranked.push(x);   // Epithet nodes (?calling=1)
    for (const [n, r] of ranked) { const b = n && r ? n.byRank[Math.min(r, n.byRank.length) - 1] : null; if (b) add(b, names.byId(n.id)); }
    for (const id of e.known || []) { const p = D.abilities[id] && D.abilities[id].passive; if (p && typeof p === 'object') add(p, names.byId(id)); }
    for (const sid of Object.keys(e.sets || {})) for (const [need, b] of Object.entries(((C.content.sets || {})[sid] || {}).bonus || {})) add(b, names.byId(`${sid}_${need}`));
    for (const iid of e.powers || []) { const it = C.content.items[iid]; if (it && it.power) add(it.power, names.of('gear', it.power.id, it.power.name)); }
    for (const id of e.known || []) {
      const walk = (o, path, object) => {
        if (!o || typeof o !== 'object') return;
        if (o.type === 'damage' && !ix.fx.has(o)) ix.fx.set(o, { ability: id, path, object, steps: null });
        for (const k of Object.keys(o)) walk(o[k], [...path, k], k === 'object' && o[k] ? o[k].id : object);
      };
      walk(D.ability(e, id), [], null);
    }
    return ix;
  }
  const effectAt = (root, path) => { let o = root; for (const k of path) { if (o == null) return null; o = o[k]; } return o && o.type === 'damage' ? o : null; };
  /** The effect before any patch, then after each patch that changed it, in the engine's order (data.js abilityOf). */
  function stepsOf(e, ix, en) {
    if (en.steps) return en.steps;
    const list = D.talentInfo(e).patches[en.ability] || [];
    const a = clone(D.abilities[en.ability]);
    let cur = clone(effectAt(a, en.path));
    en.steps = { base: cur, patched: [] };
    for (const p of [...list.filter((x) => 'set' in x), ...list.filter((x) => !('set' in x))]) {
      applyPatch(a, p);
      const next = clone(effectAt(a, en.path));
      if (JSON.stringify(next) !== JSON.stringify(cur)) en.steps.patched.push({ fx: next, mul: 'mul' in p, source: ix.patch.get(p) || (p.link && p.src ? names.byId(p.src) : null) });   // a skill link names its passive (src/sim/links.js)
      cur = next;
    }
    return en.steps;
  }

  /** Attack or spell power by source: level attributes, each worn item (or the standard kit), buffs. Sums to the engine's number. */
  function powerSplit(e, stat) {
    let c = split.get(e.derived);
    if (!c) split.set(e.derived, (c = {}));
    if (c[stat]) return c[stat];
    const cls = D.classes[e.cls] || {}, out = [];
    const key = stat === 'ap' ? (cls.apPerAgi ? 'agi' : 'str') : cls.spPerInt ? 'int' : null;
    const per = stat === 'ap' ? cls.apPerAgi || cls.apPerStr || 0 : cls.spPerInt || 0;
    const put = (source, v) => { if (v) out.push({ source, value: v }); };
    if (key) put(names.of('level', key, `Level ${e.level} ${{ agi: 'agility', str: 'strength', int: 'intellect' }[key]}`), per * Math.floor(cls.base[key] + cls.perLevel[key] * (e.level - 1)));
    if (e.gearMode === 'design') { if (key === cls.mainStat) put(names.of('gear', 'standard_kit', 'Standard kit'), per * Math.floor(C.P.gear.statPerLevel * (e.designGear || e.level))); }
    else for (const entry of Object.values(e.equip || {})) {
      const id = entry && (typeof entry === 'string' ? entry : entry.item);
      const it = id && (C.content.items || {})[id] ? resolveItem(C.content, entry, e.cls) : null;
      if (it) put(names.of('gear', id, it.name), per * ((key && (it.stats || {})[key]) || 0) + (stat === 'sp' ? (it.stats || {}).sp || 0 : 0));
    }
    if (key) {
      const keep = pending;
      for (const k of key === cls.mainStat ? [key, 'main'] : [key]) {
        pending = [];
        C.stats.mod(e, k);
        for (const m of take(k, 'add')) put(names.ofMod(m), per * m.m.add * m.n);
      }
      pending = keep;
    }
    const rest = ((e.derived && e.derived[stat]) || 0) - out.reduce((s, x) => s + x.value, 0);
    if (Math.abs(rest) > 1e-6) out.push({ source: null, value: rest });
    return (c[stat] = out);
  }
  const powerLines = (e, stat, k) => powerSplit(e, stat).map((s) => line('add', s.source ? 'flat' : 'unattributed', `${stat === 'ap' ? 'Attack' : 'Spell'} power`, s.source, k * s.value));

  /** A weapon swing x k: the roll, attack power, then every weapon-damage bonus (those scale the weapon part only). */
  function swingLines(e, s, k) {
    const out = [line('add', 'base', 'Weapon roll', names.of('gear', s.w.type || 'weapon'), k * s.roll), ...powerLines(e, 'ap', (k * s.w.speed) / 14)];
    let run = s.roll + (s.w.speed * ((e.derived && e.derived.ap) || 0)) / 14;
    for (const m of s.mods) { const f = factor(m); out.push(line('add', 'multiplied', 'Weapon damage', names.ofMod(m), k * run * (f - 1), { factor: f, appliesTo: 'weapon' })); run *= f; }
    return out;
  }
  /** The adding parts of an effect (combat.js rawAmount), each with its source. */
  function flatLines(e, dst, fx, ctx, skill) {
    const out = [];
    const put = (name, v) => { if (v) out.push(line('add', 'base', name, skill, v)); };
    put('Skill damage', levelValue(fx.amount, e.level));
    if (fx.weapon && swung) out.push(...swingLines(e, swung, fx.weapon));
    if (fx.coef) out.push(...powerLines(e, fx.coef.stat, fx.coef.k));
    if (fx.pctMaxHp) put(`${Math.round(fx.pctMaxHp * 1000) / 10}% of target max health`, fx.pctMaxHp * dst.hpMax);
    if (fx.pctOfDamage) put('Share of the hit that set it off', fx.pctOfDamage * (ctx.damage || 0));
    if (fx.pctOfHeal) put('Share of the heal that set it off', fx.pctOfHeal * (ctx.heal || 0));
    if (fx.pctOfAbsorb) put('Share of the shield', fx.pctOfAbsorb * (ctx.absorbFull || 0));
    if (fx.fromData && ctx.aura) put('Share of the hit that set it off', ctx.aura.data.per || 0);
    return out;
  }
  const sum = (ls) => ls.reduce((s, l) => s + l.value, 0);
  /** Close the gap to the engine's own number: nothing is hidden. */
  function settle(lines, v) {
    const d = v - recompute(lines);
    if (Math.abs(d) > 1e-6 * Math.max(1, Math.abs(v))) lines.push(line('add', 'unattributed', 'Unattributed', null, d));
    return lines;
  }
  const remember = (r) => { recent.push(r); if (recent.length > 40) recent.shift(); };
  const recall = (id, value) => { for (let i = recent.length - 1; i >= 0; i--) if (recent[i].src === id && (value == null || recent[i].value === value)) return recent[i]; return null; };

  return {
    tick() { recent = []; pending = []; swung = null; stack.length = 0; },
    mod(stat, m, n, kind, ref) { pending.push({ stat, m, n, kind, ref }); },
    swing(e, w, roll) { swung = { w, roll, mods: take('weaponMul', 'mul') }; pending = []; },
    /** A skill was used (combat.js fire): who, what, at whom, and the area it reached (ctx.area). */
    fire(e, ab, t, ctx) { if (onFire) onFire(e, ab, t, ctx); },
    /** Ask the engine a question (stats.mod) without its answer joining the hit being traced. */
    quiet(f) { const keep = pending; try { return f(); } finally { pending = keep; } },

    /** An effect's number (combat.js rawAmount). Heals pass through it too: only damage is kept. */
    raw(src, dst, fx, ctx, v) {
      pending = [];
      if (fx.type !== 'damage') { swung = null; return; }
      if (src.kind !== 'player') { swung = null; remember({ src: src.id, value: v, abId: ctx.abId, lines: [line('add', 'base', 'Foe ability', names.byId(ctx.abId), v)] }); return; }
      const ix = indexOf(src), en = ix.fx.get(fx);
      const skill = names.byId(en ? en.ability : ctx.abId);
      let st = en ? stepsOf(src, ix, en) : { base: fx, patched: [] };
      if (!swung && ((st.base && st.base.weapon) || st.patched.some((p) => p.fx && p.fx.weapon))) st = { base: fx, patched: [] };
      const lines = st.base ? flatLines(src, dst, st.base, ctx, skill) : [];
      const mults = [];
      let have = sum(lines), m0 = (st.base && st.base.mult) ?? 1;
      if (m0 !== 1) mults.push(line('mul', 'multiplied', 'Skill rule', skill, m0));
      for (const p of st.patched) {
        const own = p.fx ? flatLines(src, dst, p.fx, ctx, p.source) : [];
        const next = sum(own), m1 = (p.fx && p.fx.mult) ?? 1;
        if (Math.abs(next - have) > EPS) {
          if (have === 0) lines.push(...own);
          else lines.push(line('add', !p.source ? 'unattributed' : p.mul ? 'multiplied' : 'flat', 'Changes the skill', p.source, next - have, p.mul ? { factor: next / have, appliesTo: 'skill' } : null));
          have = next;
        }
        if (m1 !== m0 && m0 !== 0) mults.push(line('mul', p.source ? 'multiplied' : 'unattributed', 'Changes the skill', p.source, m1 / m0));
        m0 = m1;
      }
      lines.push(...mults);
      const times = (name, source, f) => { if (f !== 1) lines.push(line('mul', source ? 'multiplied' : 'unattributed', name, source, f)); };
      const marks = (n) => times(`Ink Marks (${n})`, names.of('rule', 'ink_marks', 'Ink Marks'), n);
      if (fx.scaleCombo) marks(ctx.combo || 0);
      if (ctx.aura && ctx.aura.def.scaleCombo) marks(ctx.aura.data.combo || 0);
      if (ctx.aura && ctx.aura.def.scaleStacks) times(`Stacks (${ctx.aura.stacks || 1})`, names.of('buff', ctx.aura.id, ctx.aura.def.name), ctx.aura.stacks || 1);
      if (ctx.mult != null && !ctx.aura) {
        const from = [...(CAST_MULT[ctx.abId] || []), ...(src.cls === 'scribe' ? ['b2_shorthand_master'] : [])].map((s) => ix.scripts.get(s)).filter(Boolean);
        times('This cast', ctx.abId === 'mender_tolling_hammers' ? names.of('rule', 'healing_bonus', 'Your healing bonus') : from.length === 1 ? from[0] : null, ctx.mult);
      }
      if (fx.perHit) times(`Foes hit (${ctx.hitCount || 0})`, skill, ctx.hitCount || 0);
      swung = null;
      remember({ src: src.id, value: v, abId: ctx.abId, object: en ? en.object : null, lines: settle(lines, v) });
    },

    /** An auto-attack's number (combat.js autoLand). */
    auto(e, p, v) {
      const cls = D.classes[e.cls], lines = swung ? swingLines(e, swung, 1) : [], mult = p.mult || 1;
      if (mult !== 1) lines.push(line('mul', 'multiplied', 'Shooting on the move', names.of('rule', 'moving_shot', 'Shooting on the move'), mult));
      if (p.hand === 'off') {
        const base = cls.offHandMult || 0.5, mods = take('offHand', 'add'), pool = mods.reduce((s, m) => s + m.m.add * m.n, base);
        lines.push(line('mul', 'multiplied', 'Off hand', names.of('rule', 'off_hand', 'Off hand'), base));
        if (pool !== base) lines.push(line('mul', 'increased', 'Off-hand damage', names.ofMod(mods[0]), pool / base, { parts: adds(mods) }));
      } else {
        for (const m of take('autoSp', 'add')) lines.push(line('add', 'flat', 'Spell power on auto attacks', names.ofMod(m), m.m.add * m.n * ((e.derived && e.derived.sp) || 0) * mult));
        for (const m of take('autoWeaponMul', 'mul')) lines.push(line('mul', 'multiplied', 'Auto-attack damage', names.ofMod(m), factor(m)));
      }
      pending = []; swung = null;
      remember({ src: e.id, value: v, abId: 'auto', lines: settle(lines, v) });
    },

    /** A number made from another: a cleave, the ink double's copy, a pet's own share. */
    derive(kind, src, from, value) {
      const r = recall(src.id, from), mods = [...take('cleavePct', 'add'), ...take('cleave', 'add')];
      pending = [];
      if (!r || r.value === value || !r.value) return;
      const source = kind === 'cleave' ? (mods[0] ? names.ofMod(mods[0]) : null) : kind === 'copy' ? names.byId('inkblade_mirrorshade') : names.of('rule', 'melee_guard', 'Weaker while you fight in melee');
      // a cleave or a copy is a whole extra hit: without its source there is no hit at all (`whole`)
      remember({ ...r, value, lines: [...r.lines, line('mul', source ? 'multiplied' : 'unattributed', { cleave: 'Cleave share', copy: 'Copied hit', pet: 'Summon share' }[kind], source, value / r.value, kind === 'pet' ? null : { whole: true })] });
    },

    begin(src, dst, raw, info, ability, school) {
      pending = [];
      const owner = src.kind === 'object' ? src.owner : src.id, r = recall(owner, raw), last = recall(owner);
      const ticks = ability === 'inkblade_deep_wound' && last && last.value ? raw / last.value : 0;      // Deep Wound: a bleed tick x the ticks left
      let lines;
      if (r) lines = r.lines.slice();
      else if (src.kind === 'mob') lines = [line('add', 'base', 'Foe swing', names.of('target', src.template, src.name), raw)];
      else if (info.gearFx) lines = [line('add', 'flat', 'Chance on hit', names.of('gear', ability), raw)];
      else if (RULE_DAMAGE[ability]) lines = [line('add', 'base', RULE_DAMAGE[ability], names.byId(ability), raw)];
      else if (ticks > 0 && Math.abs(ticks - Math.round(ticks)) < 1e-6) lines = [...last.lines, line('mul', 'multiplied', `Ticks left (${Math.round(ticks)})`, names.byId('inkblade_deep_wound'), ticks)];
      else lines = [line('add', 'unattributed', 'Set by a special rule', null, raw)];
      const ob = src.kind === 'object' ? src.obj : null;
      stack.push({ src, dst, ability, school, info, amt: raw, lines, critChance: 0, critSources: [], exact: raw,
        skill: ob ? ob.abId || ability : r && !info.gearFx ? r.abId || ability : ability, summon: ob ? ob.def.id : (r && r.object) || null });
    },

    /** One step of dealDamage just ran; `amt` is the running amount after it. */
    at(stage, amt, x) {
      const c = stack[stack.length - 1];
      if (!c) return;
      const before = c.amt, f = before ? amt / before : 1;
      const mul = (kind, name, source, v, extra) => { if (Math.abs(v - 1) > EPS) c.lines.push(line('mul', source ? kind : 'unattributed', name, source, v, extra)); };
      const add = (kind, name, source, v, extra) => { if (Math.abs(v) > EPS) c.lines.push(line('add', kind, name, source, v, extra)); };
      const foe = (id, name, v = f, extra = null) => mul('target', name, names.of('target', id, name), v, extra);
      /** Every matching mod as its own line; what they do not explain is unattributed. */
      const mods = (stat, kind, name) => {
        let left = f;
        for (const m of take(stat, 'mul')) { const v = factor(m); left /= v; mul(kind, name, names.ofMod(m), v, m.n > 1 ? { stacks: m.n } : null); }
        mul('unattributed', 'Unattributed', null, left);
      };
      switch (stage) {
        case 'done': mods('damageDone', 'multiplied', 'Damage done'); break;
        case 'level': foe('level_gap', `Level difference (${x > 0 ? '+' : ''}${x})`); break;
        case 'opener': {
          if (Math.abs(f - 1) <= EPS) break;
          const parts = adds(take('openerBonus', 'add')), rest = f - 1 - parts.reduce((s, p) => s + p.add, 0);
          if (Math.abs(rest) > EPS) parts.unshift({ source: names.of('skill', 'stealth', 'From stealth'), add: rest });
          mul('increased', 'Opening strike', parts[0].source, f, { parts });
          break;
        }
        case 'table': {
          const pay = x ? x.pay : 1, glance = x ? 1 - x.glance : 1;
          mul('multiplied', 'Weapon skill', names.of('rule', 'weapon_skill', 'Weapon skill (pays for your misses)'), pay);
          foe('glancing', 'Glancing blow', glance);
          mul('unattributed', 'Unattributed', null, f / (pay * glance));
          break;
        }
        case 'crit': {
          c.critChance = Math.max(0, Math.min(1, x || 0));
          if (c.src.kind === 'player' && c.info.canCrit !== false) {
            const base = (D.classes[c.src.cls] || {}).critBase || 0.05, gear = (c.src.derived.crit || 0) - base;
            c.critSources = [{ source: names.of('class', 'class', 'Class base'), add: base }, ...(gear > EPS ? [{ source: names.of('gear', 'crit', 'Crit on gear'), add: gear }] : []), ...adds(take('crit', 'add'))];
          }
          c.crit = Math.abs(f - 1) > EPS;
          mul('crit', 'Critical hit', names.of('rule', 'crit', 'Critical hit'), f);
          break;
        }
        case 'armor': foe('armor', 'Armor', f, { parts: take('armorMul', 'mul').map((m) => ({ source: names.ofMod(m), mul: factor(m) })) }); break;
        case 'physReduce': foe('phys_reduce', 'Armored foe'); break;
        case 'spellArmor': foe('spell_armor', 'Armor against spells'); break;
        case 'resist': foe('resist', 'Partly resisted'); break;
        case 'plating': add('target', 'Plating', names.of('target', 'plating', 'Plating'), amt - before, { parts: adds(take('platingIgnore', 'add')) }); break;
        case 'redacted': foe('redacted', 'Redacted'); break;
        case 'taken': mods('damageTaken', 'target', 'Damage taken'); break;
        case 'summonTaken': mods('summonDamageTaken', 'target', 'Summon damage taken'); break;
        case 'summonDone': mods('summonDamageDone', 'multiplied', 'Summon damage'); break;
        case 'block': c.exact = amt; foe('block', 'Blocked'); break;
        case 'round': add('rounding', 'Rounding', null, amt - before); break;
        case 'redirect': add('target', 'Taken by a friend', names.of('target', 'redirect', 'Taken by a friend'), amt - before); break;
        case 'manaShield': add('target', 'Paid from mana', names.of('target', 'mana_shield', 'Paid from mana'), amt - before); break;
        default: mul('unattributed', 'Unattributed', null, f);
      }
      c.amt = amt;
      pending = [];
    },

    end(res) {
      const c = stack.pop();
      if (!c) return;
      const lines = settle(c.lines, c.amt);
      onHit(c, { tick: C.state.tick, src: c.src.id, dst: c.dst.id, skill: c.skill, name: names.byId(c.skill).name, ability: c.ability, summon: c.summon, school: c.school, periodic: !!c.info.periodic,
        crit: !!c.crit, critChance: c.critChance, critSources: c.critSources, glancing: !!res.glancing, result: res.result, extra: !!(c.info.cleave || c.info.copied),
        dealt: c.amt, health: res.amount, absorbed: res.absorbed, exact: c.exact, lines, unattributed: lines.filter((l) => l.kind === 'unattributed').length });
    },
  };
}

// ------------------------------------------------------------------------------------------------ the range
/**
 * spec: { content, cls, level (max), seed (1), ranks: { node: n } | build: a named build's id, passives: [passive pick ids],
 *   gear: 'standard' | 'none' | { slot: item }, targets: see setTargets, force (ranks past the rules; compareTalent only) }
 */
export function createRange(spec) {
  const { cls, seed = 1 } = spec;
  if (!spec.content || !(spec.content.classes || {})[cls]) throw new Error(`createRange: no class ${cls}`);
  const content = rangeContent(spec.content);
  const maxLevel = content.progression.maxLevel;
  const level = Math.max(1, Math.min(maxLevel, spec.level == null ? maxLevel : spec.level | 0));
  const world = createWorld({ seed, content });
  const C = world.internals, K = C.combat, D = C.data;
  const gear = spec.gear == null ? 'standard' : spec.gear;
  const heroId = world.addPlayer({ name: 'Trainee', cls, level, zone: ZONE, x: HX, y: HY,
    ...(gear === 'standard' ? { gearMode: 'design' } : { gearMode: 'items', equip: gear === 'none' ? {} : clone(gear) }) });
  const hero = world.get(heroId);
  const isPassive = (a) => !!a.passive && typeof a.passive === 'object';
  const mine = Object.values(D.abilities).filter((a) => a.cls === cls);
  const picks = ((content.builds2 || {}).skillPicks || {})[cls] || [];
  // every skill of the class, both sides of every pick; a passive pick is a talent in all but name, so it is chosen
  for (const a of mine) if (!isPassive(a)) C.prog.learn(hero, a.id);
  const home = { x: hero.x, y: hero.y };
  const first = D.ability(hero, D.classes[cls].startBar[0]);
  const reach = first.range && first.range.max > 40 ? Math.min(112, first.range.max - 16) : 24;
  const names = sourceNames(C);

  let targets = [], T = null, M = null;
  const isTarget = (e) => !!e && targets.includes(e.id);
  const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
  const heldHp = (m) => (T.hold != null ? Math.max(1, Math.round(T.hold * m.hpMax)) : m.hpMax);

  // ---------------------------------------------------------------- the meter
  function clearMeter() {
    M = { start: null, total: 0, hits: 0, crits: 0, ableToCrit: 0, avoided: {}, skills: new Map(), summons: new Map(), seconds: [], list: [], byTarget: {}, refills: 0,
      taken: { total: 0, absorbed: 0, blocked: 0, hits: 0, avoided: {}, healed: 0, deaths: 0, cheatDeaths: 0 },
      uses: new Map(), last: new Map(), useNo: 0, rings: [], ringNo: 0, buffs: new Map() };
  }
  const newRow = (id) => ({ id, name: names.byId(id).name, total: 0, hits: 0, crits: 0, ableToCrit: 0, periodic: 0, biggest: 0, avoided: 0,
    casts: 0, landed: 0, reached: 0, mostFoes: 0, onMain: 0, onOthers: 0 });
  const skillRow = (id) => { if (!M.skills.has(id)) M.skills.set(id, newRow(id)); return M.skills.get(id); };
  function summonRow(id, def = null) {
    let r = M.summons.get(id);
    if (!r) M.summons.set(id, (r = { ...newRow(id), kind: 'placed', up: 0, most: 0, out: 0, until: null, timeless: false, duration: null, hurt: 0 }));
    if (def) { r.name = def.name || r.name; r.kind = def.pet || def.copy ? 'summon' : 'placed'; r.duration = def.duration ?? null; }
    return r;
  }
  const begun = () => { if (M.start == null) M.start = world.tick; };
  function tally(r, h) { r.total += h.dealt; r.hits++; if (h.crit) r.crits++; if (h.crit || h.critChance > 0) r.ableToCrit++; }
  function count(r, h) { tally(r, h); if (h.periodic) r.periodic += h.dealt; r.biggest = Math.max(r.biggest, h.dealt); }
  function onHit(c, h) {
    const charmed = c.src.charmedBy === heroId, ours = isTarget(c.dst) && (c.src === hero || c.src.owner === heroId || charmed);
    if (charmed) h.summon = h.skill = 'scribe_rewrite';
    M.list.push(h); if (M.list.length > MAX_HITS) M.list.shift();
    if (c.dst === hero) { const t = M.taken; t.total += h.health; t.absorbed += h.absorbed; t.hits++; if (h.result === 'block') t.blocked++; buffSaved(h, c.src); return; }
    if (!ours) return;
    begun();
    tally(M, h);
    M.byTarget[h.dst] = (M.byTarget[h.dst] || 0) + h.dealt;
    const s = Math.floor((world.tick - M.start) / TICK_HZ);
    M.seconds[s] = (M.seconds[s] || 0) + h.dealt;
    count(skillRow(h.skill), h);
    if (h.summon) count(summonRow(h.summon), h);
    reachOf(h);
    buffShare(h);
  }

  // ---------------------------------------------------------------- area: each use of a skill and the foes it reached
  // A use is one cast (a channel is one use however often it pulses). What is not cast (auto attacks, a summon's strikes,
  // an effect set off by something else) counts each moment it strikes as a use. Every hit belongs to the newest use of
  // its skill: a placed zone or a damage over time keeps adding to the cast that put it out.
  const px = (v) => v / SUB;
  function newUse(skill, target, cast) {
    const u = { n: ++M.useNo, skill, tick: world.tick, target, cast, foes: new Map(), total: 0, main: 0, ring: null };
    M.uses.set(u.n, u);
    if (M.uses.size > 600) M.uses.delete(M.uses.keys().next().value);
    M.last.set(skill, u);
    if (cast) skillRow(skill).casts++;
    return u;
  }
  function onFire(e, ab, t, ctx) {
    if (e !== hero) return;
    const was = M.last.get(ab.id), chan = ab.channel && hero.cast ? hero.cast : null;
    if (chan && was && was.chan === chan) return;
    begun();
    const u = newUse(ab.id, t && t !== hero ? t.id : null, true);
    u.chan = chan;
    if (ctx.area) {
      const a = ab.area, [fx, fy] = t && t !== hero ? unitTo(hero, t, hero.dir) : [1, 0];
      u.ring = { n: ++M.ringNo, use: u.n, skill: ab.id, tick: world.tick, shape: a.shape, at: a.at || 'self', radius: a.radius || 0, angle: a.angle || 0, length: a.length || 0, width: a.width || 0,
        x: px(ctx.area.cx - home.x), y: px(ctx.area.cy - home.y), dx: fx, dy: fy, max: a.maxTargets || 0, inShape: ctx.area.enemies.filter(isTarget).length,
        hurts: /"type":"damage"/.test(JSON.stringify(ab.effects || [])) };
      M.rings.push(u.ring);
      if (M.rings.length > 40) M.rings.shift();
    }
  }
  function reachOf(h) {
    let u = M.last.get(h.skill);
    if (!u || (!u.cast && u.tick !== h.tick)) u = newUse(h.skill, h.extra ? null : h.dst, false);
    const r = skillRow(h.skill);
    if (!u.foes.size) r.landed++;
    if (!u.foes.has(h.dst)) { r.reached++; u.foes.set(h.dst, 0); r.mostFoes = Math.max(r.mostFoes, u.foes.size); }
    u.foes.set(h.dst, u.foes.get(h.dst) + h.dealt);
    u.total += h.dealt;
    const main = h.dst === (u.target ?? targets[0]);           // a copy on the same foe is still on the main target
    if (main) { u.main += h.dealt; r.onMain += h.dealt; } else r.onOthers += h.dealt;
    h.use = u.n; h.onMain = main;
  }

  // ---------------------------------------------------------------- buffs and auras: how long they were up, what they added
  // Up: a tick counts when the aura is on the hero (hers, or from her summons) or on any target (hers). Added: each hit's
  // own lines. A "damage done" or "damage taken" line of x f made the hit f times bigger, so without that one source the
  // hit would be hit / f (added = hit - hit / f). A cleave or a copy (Storm Quiver's jump) is a whole hit it added. A flat
  // amount (power from a buff) is its share of the adds, times what the hit became. Saved: the same on the hits she took.
  const ownSrc = (id) => id === heroId || (world.get(id) && world.get(id).owner === heroId);
  function buffRow(id, name) {
    let r = M.buffs.get(id);
    if (!r) M.buffs.set(id, (r = { id, name, you: 0, foes: 0, stackTicks: 0, most: 0, kind: null, added: 0, hits: 0, saved: 0, crit: 0, stat: new Set() }));
    return r;
  }
  function upTick() {
    const seen = new Map();
    const put = (a, where) => {
      if (!a.def || !a.def.name || !ownSrc(a.src)) return;
      const k = seen.get(a.def.id) || { a, where: new Set(), stacks: 0 };
      k.where.add(where); k.stacks = Math.max(k.stacks, a.stacks || 1); seen.set(a.def.id, k);
    };
    for (const a of hero.auras) put(a, 'you');
    for (const id of targets) for (const a of world.get(id).auras || []) put(a, 'foes');
    for (const [id, k] of seen) {
      const r = buffRow(id, k.a.def.name);
      r.kind = k.a.def.kind || r.kind;
      for (const w of k.where) r[w]++;
      r.stackTicks += k.stacks; r.most = Math.max(r.most, k.stacks);
      for (const m of k.a.def.mods || []) r.stat.add(m.stat);
    }
  }
  function buffShare(h) {
    const lines = h.lines, firstMul = lines.findIndex((l) => l.op === 'mul');
    const adds = lines.slice(0, firstMul < 0 ? lines.length : firstMul).reduce((s, l) => s + l.value, 0);
    const got = new Map();
    lines.forEach((l, i) => {
      if (!l.source || l.source.type !== 'buff') return;
      let v = 0;
      if (l.whole) v = h.dealt;
      else if (l.op === 'mul' && l.value > 0) v = h.dealt * (1 - 1 / l.value);
      else if (l.op === 'add' && (firstMul < 0 || i < firstMul) && adds > 0) v = (h.dealt * l.value) / adds;
      got.set(l.source.id, { name: l.source.name, v: (got.get(l.source.id) || { v: 0 }).v + v });
    });
    for (const c of h.critSources || []) if (c.source && c.source.type === 'buff') { const r = buffRow(c.source.id, c.source.name); r.crit = Math.max(r.crit, c.add); }
    for (const [id, x] of got) { const r = buffRow(id, x.name); r.added += x.v; r.hits++; }
  }
  /** What her own buffs kept off her on one hit she took: damage-taken lines, and armor from a buff (the engine's own armor rule, run without it). */
  function buffSaved(h, attacker) {
    for (const l of h.lines) if (l.source && l.source.type === 'buff' && l.op === 'mul' && l.value > 0 && l.value < 1) buffRow(l.source.id, l.source.name).saved += h.dealt * (1 / l.value - 1);
    const arm = h.lines.find((l) => l.kind === 'target' && l.source && l.source.id === 'armor' && l.op === 'mul');
    if (!arm || !(arm.value > 0)) return;
    const PA = C.P.combat.armor, lv = (attacker && attacker.level) || 1, cutOf = (a) => (a > 0 ? Math.min(PA.cap, a / (a + PA.perLevel * lv + PA.flat)) : 0);
    const a = ((hero.stats && hero.stats.armor) || 0) * C.trace.quiet(() => C.stats.mod(hero, 'armorMul').mul);
    for (const au of hero.auras) {
      if (!au.def || !ownSrc(au.src)) continue;
      const m = (au.def.mods || []).filter((x) => x.stat === 'armor' && x.mul).reduce((f, x) => f * Math.pow(x.mul, au.stacks || 1), 1);
      if (m === 1) continue;
      const without = (h.dealt / arm.value) * (1 - cutOf(a / m));
      buffRow(au.def.id, au.def.name).saved += Math.max(0, without - h.dealt);
    }
  }
  function watch(events) {
    const t = M.taken;
    for (const ev of events) {
      if (ev.type === 'cast_start' && ev.src === heroId) begun();
      else if (ev.type === 'damage' && ev.result !== 'hit' && ev.result !== 'block') {
        if (ev.dst === heroId) t.avoided[ev.result] = (t.avoided[ev.result] || 0) + 1;
        else if (ev.src === heroId) { begun(); M.avoided[ev.result] = (M.avoided[ev.result] || 0) + 1; skillRow(ev.ability).avoided++; }
      } else if (ev.type === 'damage') { const o = world.get(ev.dst); if (o && o.kind === 'object' && o.owner === heroId) summonRow(o.obj.def.id, o.obj.def).hurt += ev.amount; }
      else if (ev.type === 'heal' && ev.dst === heroId) t.healed += ev.amount;
      else if (ev.type === 'death' && ev.id === heroId) t.deaths++;
      else if (ev.type === 'cheat_death' && ev.id === heroId) t.cheatDeaths++;
    }
    for (const r of M.summons.values()) { r.out = 0; r.until = null; r.timeless = false; }
    for (const o of world.state.ents) {
      if (o.kind !== 'object' || !o.obj || o.owner !== heroId) continue;
      begun();
      const r = summonRow(o.obj.def.id, o.obj.def);
      r.out++; r.most = Math.max(r.most, r.out);
      if (o.obj.until == null) r.timeless = true; else r.until = Math.max(r.until || 0, o.obj.until);
    }
    for (const r of M.summons.values()) if (r.out) r.up++;
    if (M.start != null) upTick();
  }
  /**
   * Everything measured since the last reset, from the first cast or hit to now. `window`: seconds in the trend's rolling DPS.
   * critRate: crits per landed hit; critRateOfAble: per hit that could crit (most damage over time cannot).
   */
  function meter({ window = 5 } = {}) {
    const ticks = M.start == null ? 0 : Math.max(1, world.tick - M.start + 1), secs = ticks / TICK_HZ;
    const dps = (v) => (secs ? round(v / secs, 2) : 0);
    const crits = (r) => ({ crits: r.crits, critRate: r.hits ? round(r.crits / r.hits) : 0, critRateOfAble: r.ableToCrit ? round(r.crits / r.ableToCrit) : 0 });
    const trend = [];
    for (let i = 0; i < Math.ceil(secs); i++) {
      let w = 0;
      for (let j = Math.max(0, i - window + 1); j <= i; j++) w += M.seconds[j] || 0;
      const span = Math.min(window, i + 1, secs > i ? Math.min(i + 1, secs) : secs);
      trend.push({ t: i + 1, damage: M.seconds[i] || 0, dps: round(w / span, 2) });
    }
    const view = (r) => ({ id: r.id, name: r.name, total: r.total, dps: dps(r.total), share: M.total ? round(r.total / M.total) : 0, hits: r.hits, average: r.hits ? round(r.total / r.hits, 2) : 0,
      biggest: r.biggest, overTime: r.periodic, avoided: r.avoided, ...crits(r) });
    // casts: times it was used; uses: casts, or strikes for what is not cast; foesPerUse: foes reached per use that landed
    const area = (r) => ({ area: areaOf(r.id), casts: r.casts, uses: r.landed, foesPerUse: r.landed ? round(r.reached / r.landed, 2) : 0, mostFoes: r.mostFoes, onMain: r.onMain, onOthers: r.onOthers });
    const up = (n) => round(Math.min(1, n / ticks));
    const order = (a, b) => b.total - a.total || (a.id < b.id ? -1 : 1);
    return { seconds: round(secs, 2), total: M.total, dps: dps(M.total), hits: M.hits, ...crits(M), avoided: { ...M.avoided }, refills: M.refills,
      skills: [...M.skills.values()].map((r) => ({ ...view(r), ...area(r) })).sort(order),
      // her buffs and her debuffs on the targets: uptime (on her, on any target), stacks, damage added (and its share), damage saved
      buffs: [...M.buffs.values()].map((r) => ({ id: r.id, name: r.name, kind: r.kind, upOnYou: up(r.you), upOnFoes: up(r.foes), stacks: r.you + r.foes ? round(r.stackTicks / Math.max(r.you, r.foes), 2) : 0, mostStacks: r.most,
        added: r.added, share: M.total ? round(r.added / M.total) : 0, hits: r.hits, saved: r.saved, crit: r.crit, stats: [...r.stat] }))
        .sort((a, b) => b.added + b.saved - a.added - a.saved || Math.max(b.upOnYou, b.upOnFoes) - Math.max(a.upOnYou, a.upOnFoes) || (a.id < b.id ? -1 : 1)),
      rings: M.rings.map((g) => ({ ...g, hit: (M.uses.get(g.use) || { foes: new Map() }).foes.size })),
      // remaining: seconds left on the newest one out; null = it stays until told otherwise; 0 = none out
      summons: [...M.summons.values()].map((r) => ({ ...view(r), kind: r.kind, out: r.out, mostOut: r.most, uptime: round(Math.min(1, r.up / Math.max(1, ticks))), duration: r.duration,
        remaining: !r.out ? 0 : r.timeless ? null : round((r.until - world.tick) / TICK_HZ, 2), damageTaken: r.hurt })).sort(order),
      targets: targets.map((id) => { const m = world.get(id); return { id, name: m.name, hp: m.hp, hpMax: m.hpMax, damageTaken: M.byTarget[id] || 0 }; }),
      trend, taken: { ...M.taken, avoided: { ...M.taken.avoided } } };
  }

  // ---------------------------------------------------------------- targets
  /**
   * { kind: 'single' | 'pack' | 'boss', count (pack: 3), adds (boss: plain dummies round it, 0), layout: 'line' | 'cluster',
   *   level (the hero's), distance (px), traits: ['armored', ...],
   *   hitBack: false, mob: a foe's id from the content (its body and numbers; a boss's scripted fight does not run),
   *   hold: null | 0..1 (keep its health at this share, for skills that need a wounded foe) }
   * 'line' stands a pack in a row across her front, 18 px apart. 'cluster' packs them about a tile apart round the first (CLUSTER), so a
   * circle or a cone reaches some and not others. The first target is always the one in front, the one she aims at.
   * A target never dies: at 0 health it is full again (meter().refills).
   */
  function setTargets(t = {}) {
    if (t.mob && !spec.content.mobs[t.mob]) throw new Error(`setTargets: no foe ${t.mob}`);
    for (const id of targets) { const e = world.get(id); if (e) C.remove(e); }
    targets = [];
    T = { kind: 'single', level, distance: reach, traits: [], hitBack: false, mob: null, hold: null, layout: 'line', adds: 0, ...t };
    const boss = T.kind === 'boss', adds = boss ? Math.max(0, Math.min(CLUSTER.length - 1, T.adds | 0)) : 0;
    const n = T.kind === 'pack' ? Math.max(1, Math.min(10, T.count || 3)) : 1 + adds, id = T.mob || 'range_dummy';
    const dummy = (mid, name, big) => ({ id: mid, name, level: T.level, sprite: 'briar_wolf', faction: 'hostile', family: 'range', behavior: 'passive', aggroRadius: 0, wander: 0,
      traits: [...T.traits], ...(big ? { boss: true, elite: true } : {}) });
    if (!T.mob) content.mobs[id] = dummy(id, boss ? 'Boss Dummy' : 'Training Dummy', boss);
    if (adds) content.mobs.range_add = dummy('range_add', 'Training Dummy', false);
    const cluster = T.layout === 'cluster' || adds > 0;
    for (let i = 0; i < n; i++) {
      const m = world.get(world.spawnMob({ mob: i && adds ? 'range_add' : id, zone: ZONE, x: HX, y: HY, level: T.level, wander: 0, temporary: true }));
      const [ox, oy] = cluster ? CLUSTER[i] : [0, (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 18];
      m.spawn.x = home.x + Math.round((T.distance + ox) * SUB); m.spawn.y = home.y + oy * SUB;
      targets.push(m.id);
    }
    reset();
    return targets.slice();
  }
  /** Where everything stands, in px from where she starts (x to the targets): her, the targets, what she has out. */
  function layout() {
    const at = (e) => ({ x: round(px(e.x - home.x), 2), y: round(px(e.y - home.y), 2) });
    return { hero: { ...at(hero), dead: !!hero.dead }, foes: targets.map((id) => { const m = world.get(id); return { ...at(m), boss: !!(m.mob && m.mob.boss), r: m.radius || 0 }; }),
      objects: world.state.ents.filter((o) => o.kind === 'object' && o.obj && o.owner === heroId).map((o) => ({ id: o.obj.def.id, ...at(o), radius: o.obj.def.radius || (o.obj.def.trigger && o.obj.def.trigger.radius) || 0, pet: !!(o.obj.def.pet || o.obj.def.copy) })) };
  }

  // ---------------------------------------------------------------- what each skill reaches, from its data as she has it now
  // The engine's own fallbacks where the data leaves a radius out (combat.js recipients and splash), so the words say what
  // it does; qa/sim/rangearea.test.mjs checks them against real casts.
  const NEAR = { enemies_near_holder: 48, other_near_target: 32, enemies_near_self: 40 };
  const CLEAVE_RANGE = 32, LINE = { length: 256, width: 16 };
  /** [{ shape: 'circle' | 'cone' | 'line' | 'near' | 'bounce' | 'zone' | 'jump', at, radius, angle, length, width, count, max, pct }], px. */
  function areaOf(id) {
    const ab = id === 'auto' ? null : D.ability(hero, id), out = [], seen = new Set();
    const add = (x) => { const k = JSON.stringify(x); if (!seen.has(k)) { seen.add(k); out.push(x); } };
    if (ab) {
      if (ab.area) add({ shape: ab.area.shape, at: ab.area.at || 'self', radius: ab.area.radius || 0, angle: ab.area.angle || 0, length: ab.area.length || 0, width: ab.area.shape === 'line' ? ab.area.width || 16 : 0, max: ab.area.maxTargets || 0 });
      if (ab.bounce) add({ shape: 'bounce', count: ab.bounce.count, radius: ab.bounce.radius });
      if (ab.flow) add({ shape: 'line', at: 'self', length: ab.flow.distance, width: ab.flow.width, max: 0 });
      const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) { for (const v of o) walk(v); return; }
        if (NEAR[o.to]) add({ shape: 'near', at: o.to === 'enemies_near_self' ? 'self' : o.to === 'other_near_target' ? 'other' : 'holder', radius: o.radius || NEAR[o.to], max: o.to === 'other_near_target' ? 1 : o.maxTargets || 0 });
        if (o.to === 'enemies_in_line') add({ shape: 'line', at: 'target', length: o.length || LINE.length, width: o.width || LINE.width, max: 0 });
        if (o.type === 'summon' && o.object && !o.object.pet && !o.object.copy) {
          const r = o.object.radius || (o.object.trigger && o.object.trigger.radius) || o.object.reach || 0;
          if (r) add({ shape: 'zone', at: o.object.at || 'self', radius: r, max: 0, lasts: o.object.duration ?? null });
        }
        for (const [k, v] of Object.entries(o)) if (k !== 'area' && k !== 'bounce' && k !== 'flow') walk(v);
      };
      walk([ab.effects, ab.land, ab.onCast]);
    }
    const ctx = { ability: id, school: ab ? ab.school : 'physical', target: world.get(targets[0]) }, mod = (k) => C.trace.quiet(() => C.stats.mod(hero, k, ctx).add);
    const n = Math.floor(mod('cleave'));
    if (n > 0) add({ shape: 'jump', count: n, radius: mod('cleaveRange') || CLEAVE_RANGE, pct: mod('cleavePct') || 0.5 });
    return out;
  }
  const think = C.ai.think, cheat = C.scripts.cheatDeath;
  C.ai.think = (m) => {
    if (!isTarget(m) || m.ai.mode === 'charmed') return think(m);
    if (T.hitBack) {                                    // comes for her at once, and never walks off healed and immune
      if (m.ai.mode === 'reset') { m.ai.mode = 'idle'; m.threat = {}; }
      if (m.ai.mode === 'idle' && !hero.dead) C.ai.engage(m, hero, false);
      return think(m);
    }
    m.ai.vx = 0; m.ai.vy = 0;
  };
  C.scripts.cheatDeath = (dst, src) => {
    if (!isTarget(dst)) return cheat(dst, src);
    dst.hp = heldHp(dst);
    M.refills++;
    return true;
  };

  // ---------------------------------------------------------------- time and commands
  function step() {
    C.trace.tick();
    const ev = world.step();
    watch(ev);
    for (const id of targets) {
      const m = world.get(id);
      if (T.hold != null) m.hp = heldHp(m);
      // a dummy that was knocked or pulled away stands back where it was a second later
      if (T.hitBack || m.ai.mode === 'charmed') continue;
      if (m.forced) m.rangeMoved = world.tick;
      else if ((m.x !== m.spawn.x || m.y !== m.spawn.y) && world.tick - (m.rangeMoved || 0) > TICK_HZ) { m.x = m.spawn.x; m.y = m.spawn.y; }
    }
    return ev;
  }
  /** Run `seconds`; `each()` is called before every tick. Returns the events. */
  function run(seconds, each) {
    const out = [];
    for (let i = 0, n = Math.round(seconds * TICK_HZ); i < n; i++) { if (each) each(); out.push(...step()); }
    return out;
  }
  const command = (cmd) => world.enqueue(heroId, cmd);
  /** Use a skill now (the same command the skill bar sends). Returns { ok, reason } after one tick. */
  function cast(ability, { target = hero.target, at = null } = {}) {
    command({ t: 'cast', ability, ...(target != null ? { target } : {}), ...(at ? { at } : {}) });
    const f = step().find((e) => e.type === 'cast_fail' && e.src === heroId);
    return f ? { ok: false, reason: f.reason } : { ok: true, reason: null };
  }
  function canUse(id) {
    const ab = D.ability(hero, id), t = world.get(hero.target);
    if (!ab || !hero.known.includes(id) || isPassive(ab) || !K.cdReady(hero, ab)) return false;
    const c = K.costOf(hero, ab, t), r = K.abRange(hero, ab), need = ab.requires || {};
    if (c && hero.res && hero.res.kind === c.kind && hero.res.cur < c.amount) return false;
    if (r && t && ab.target === 'enemy' && (distPx(hero, t) > r.max || distPx(hero, t) < r.min)) return false;
    if (need.combo && K.comboFor(hero, t) < need.combo) return false;
    if (need.rideable || (need.outOfCombat && hero.inCombat) || (need.stealthed && !C.stats.hasFlag(hero, 'stealth'))) return false;
    // never write a lasting effect over itself
    const own = (ab.effects || []).find((f) => f.type === 'aura' && f.aura && (ab.toggle || f.aura.tick || f.aura.kind === 'buff'));
    if (own) for (const u of [hero, t]) { const a = u && C.stats.findAura(u, own.aura.id, heroId); if (a && (a.until == null || a.until - world.tick >= TICK_HZ)) return false; }
    const s = (ab.effects || []).find((f) => f.type === 'summon' && f.object && (f.object.duration || 99) > 8);
    return !(s && world.state.ents.filter((o) => o.kind === 'object' && o.obj && o.owner === heroId && o.obj.def.id === s.object.id).length >= (s.object.max || 1));
  }
  /**
   * Fight for `seconds`: auto attack on, the first skill in `skills` that is ready (a list, or a function that returns one
   * skill id or null), and a walk back when a leap carried her out of reach. A simple order of buttons, not a best play.
   */
  function fight(seconds, skills = []) {
    command({ t: 'attack', id: hero.target });
    return run(seconds, auto(skills));
  }
  /** What fight() does before each tick, for a caller that runs the time itself: run(0.05, auto(skills)). */
  function auto(skills = []) {
    return () => {
      if (hero.dead || hero.cast || hero.forced) return;
      const t = world.get(hero.target), far = t && distPx(hero, t) > T.distance + 12;
      if (far) { command({ t: 'move', dx: Math.abs(t.x - hero.x) > 8 * SUB ? Math.sign(t.x - hero.x) : 0, dy: Math.abs(t.y - hero.y) > 8 * SUB ? Math.sign(t.y - hero.y) : 0 }); return; }
      if (hero.mx || hero.my) command({ t: 'move', dx: 0, dy: 0 });
      if (!hero.autoOn) command({ t: 'attack', id: hero.target });
      if (world.tick + 1 < hero.gcdUntil) return;
      const id = typeof skills === 'function' ? skills() : skills.find(canUse);
      if (id) command({ t: 'cast', ability: id, target: hero.target });
    };
  }
  /** Back to a fresh start: health, resource, cooldowns, buffs, summons, the meter. Talents, gear and targets stay. */
  function reset() {
    for (const o of world.state.ents.filter((x) => x.kind === 'object')) C.remove(o);
    world.state.proj = [];
    for (const e of [hero, ...targets.map((id) => world.get(id))]) {
      Object.assign(e, { auras: [], cd: {}, charges: {}, icd: {}, dr: {}, cast: null, forced: null, gcdUntil: 0, schoolLock: null });
      C.stats.recalc(e);
      if (e === hero) continue;
      Object.assign(e, { threat: {}, target: null, x: e.spawn.x, y: e.spawn.y, hp: heldHp(e) });
      Object.assign(e.ai, { mode: 'idle', target: null, vx: 0, vy: 0 });
      if (e.charmedBy != null) { e.charmedBy = null; e.faction = 'hostile'; }
    }
    Object.assign(hero, { x: home.x, y: home.y, mx: 0, my: 0, dead: false, respawnAt: null, combo: null, counters: {}, autoOn: false, swing: { main: 0, off: 0 },
      inCombat: false, lastCombat: -99999, lastOpener: null, b2Stored: null, target: targets[0] ?? null, hp: hero.hpMax });
    if (hero.res) hero.res.cur = hero.res.kind === 'resolve' ? 0 : hero.res.max;
    clearMeter();
  }

  // ---------------------------------------------------------------- talents
  /** Set every talent at once, free. The real rules decide (points, tiers, forks, keystones). { ok, reason }. */
  function setRanks(ranks, { force = false } = {}) {
    if (!hero.b2) return { ok: false, reason: 'off' };
    const r = Object.fromEntries(Object.entries(ranks || {}).filter(([, n]) => n > 0));
    if (Object.keys(r).some((id) => !D.b2Index[id] || D.b2Index[id].cls !== cls)) return { ok: false, reason: 'unknown' };
    if (!force && !C.b2.legal(hero, r)) return { ok: false, reason: 'rules' };
    hero.build.ranks = r;
    D.forget(heroId);
    fitHands(content, hero);          // Greatblade: the shield off, or back on, as in play
    C.b2.syncGrants(hero);
    if (T) reset();
    return { ok: true, reason: null };
  }
  /**
   * Epithets (?calling=1): the hero's Epithet and its ranks, free, by the real rules (its class, at most level - 40
   * points, tiers, and the tracks and the Epithet together within the level). null or no id: none. { ok, reason }.
   */
  function setCalling(sp, { force = false } = {}) {
    if (!content.callings || !hero.b2) return { ok: false, reason: 'off' };
    const b = hero.build, was = { calling: b.calling, callingRanks: b.callingRanks, callingTaken: b.callingTaken };
    const back = (reason) => { Object.assign(b, was); for (const k of Object.keys(was)) if (was[k] === undefined) delete b[k]; D.forget(heroId); return { ok: false, reason }; };
    if (!sp || sp.id == null) { delete b.calling; delete b.callingRanks; delete b.callingTaken; D.forget(heroId); if (T) reset(); return { ok: true, reason: null }; }
    if (!(content.callings.byClass[cls] || []).includes(sp.id)) return { ok: false, reason: 'unknown' };
    const ranks = Object.fromEntries(Object.entries(sp.ranks || {}).filter(([, n]) => n > 0));
    b.calling = sp.id; b.callingTaken = true; b.callingRanks = {};
    D.forget(heroId);
    if (!force && !C.b2.callingLegal(hero, ranks)) return back('rules');
    b.callingRanks = ranks;
    D.forget(heroId);
    if (!force && !C.b2.legal(hero, b.ranks)) return back('rules');
    C.b2.syncGrants(hero);
    if (T) reset();
    return { ok: true, reason: null };
  }
  /** The passive skill picks in use (levels 25 to 45): at most one side of each pick, as in play. */
  function setPassives(ids) {
    const all = mine.filter(isPassive).map((a) => a.id);
    if (ids.some((id) => !all.includes(id))) return { ok: false, reason: 'unknown' };
    if (picks.some((p) => p.options.filter((id) => ids.includes(id)).length > 1)) return { ok: false, reason: 'pick' };
    hero.known = hero.known.filter((id) => !all.includes(id)).concat(ids);
    D.forget(heroId);
    if (T) reset();
    return { ok: true, reason: null };
  }

  clearMeter();
  C.trace = createLedger(C, names, onHit, onFire);
  let ranks = spec.ranks || {}, passives = spec.passives || [];
  if (spec.build) {
    const b = content.builds2.classes[cls].builds.find((x) => x.id === spec.build);
    if (!b) throw new Error(`createRange: no build ${spec.build}`);
    ranks = {};
    for (const id of b.path.slice(0, level)) ranks[id] = (ranks[id] || 0) + 1;
    if (!spec.passives) passives = Object.entries(b.picks).filter(([lv, id]) => level >= Number(lv) && D.abilities[id] && isPassive(D.abilities[id])).map(([, id]) => id);
  }
  const okP = setPassives(passives), okR = setRanks(ranks, { force: !!spec.force });
  if (!okP.ok) throw new Error(`createRange: passives refused (${okP.reason})`);
  if (!okR.ok && Object.keys(ranks).length) throw new Error(`createRange: talents refused (${okR.reason})`);
  if (spec.calling) { const okC = setCalling(spec.calling, { force: !!spec.force }); if (!okC.ok) throw new Error(`createRange: epithet refused (${okC.reason})`); }
  setTargets(spec.targets || {});
  return {
    world, hero, level, cast, step, run, auto, fight, reset, setTargets, setRanks, setPassives, setCalling, meter, canUse, layout, areaOf,
    /** One use of a skill: { n, skill, target, cast, total, main, foes: [{ id, damage }], ring }; null once it is old. */
    use: (n) => { const u = M.uses.get(n); return u ? { n: u.n, skill: u.skill, target: u.target, cast: u.cast, tick: u.tick, total: u.total, main: u.main, foes: [...u.foes].map(([id, damage]) => ({ id, damage })), ring: u.ring } : null; },
    get targets() { return targets.slice(); },
    get ranks() { return { ...((hero.build || {}).ranks || {}) }; },
    /** Skills to press; the passive picks; the class's talent nodes; the points as the talents window counts them. */
    skills: () => mine.filter((x) => !isPassive(x)).map((x) => x.id),
    passivePicks: () => mine.filter(isPassive).map((x) => x.id),
    nodes: () => Object.values(D.b2Index).filter((n) => n.cls === cls),
    points: () => C.b2.points(hero),
    /** Breakdowns, newest first: { dealt, crit, lines: [{ op: 'add' | 'mul', kind, name, source, value }], ... }. */
    hits: ({ skill = null, summon = null, incoming = false, limit = MAX_HITS } = {}) => M.list
      .filter((h) => (h.dst === heroId) === incoming && (!skill || h.skill === skill) && (!summon || h.summon === summon)).reverse().slice(0, limit),
  };
}

// ------------------------------------------------------------------------------------------------ compare
const COMPARE_SECONDS = 15;
const METRICS = ['hit', 'total', 'critChance', 'healing', 'shield', 'cost', 'castTime', 'cooldown', 'charges', 'range', 'radius', 'duration', 'copies'];
// modifiers the numbers above can show; DEFENCE ones show when she is hit; any other is named in the notes
const SHOWN = ['damageDone', 'crit', 'healingDone', 'absorbDone', 'cost', 'castTime', 'range', 'weaponMul', 'autoWeaponMul', 'autoSpeed', 'autoSp', 'offHand', 'cleave', 'cleavePct', 'cleaveRange', 'openerBonus', 'summonDamageDone'];
const STAT_TEXT = { speed: 'move speed', manaMax: 'max mana', manaRegen: 'mana regeneration', focusRegen: 'Focus regeneration', threat: 'threat', leech: 'health back from damage dealt', leechLowest: 'healing from damage dealt',
  pushback: 'how far hits push a cast back', snareDuration: 'how long roots and slows last', moveShot: 'Auto Shot while moving', castMove: 'casting while walking', platingIgnore: 'damage against plated foes', comboMax: 'the most Ink Marks',
  hitResolve: 'Resolve from hits taken', blockResolve: 'Resolve from blocks', autoResolve: 'Resolve from auto attacks', stormShots: 'the school of your shots',
  drainResist: 'Resolve lost to heavy blows', brandJump: 'Brand jumping when a foe dies', hastyNote: 'an instant spell after a walk', snapShot: 'the first Auto Shot after you stop', ruthless: 'the chance to keep an Ink Mark',
  stealthNotice: 'how soon foes notice you in Fade', cutWordIcd: 'how often Cut the Word is ready' };
const DEFENCE = ['damageTaken', 'dodge', 'parry', 'block', 'armor', 'maxHp', 'resist', 'spellArmor', 'manaShield', 'healingTaken'];

/** Average dice, so two runs differ only by the talent: middle rolls, no misses, crits counted by their chance. */
function calm(R) {
  const rng = R.world.internals.rng;
  rng.next = () => 0.5;
  rng.fork = () => ({ next: () => 0.999999, state: 0 });
}

/** A hit on average dice: a sure crit stays a crit; the rest count their chance to crit. */
const averageHit = (h, mult) => (h.crit ? h.exact : h.exact * (1 + h.critChance * (mult - 1)));

/**
 * The same simple fight (fight()) on average dice, so two builds differ only by the build: { seconds, total, dps }.
 * A generator, so a screen can spread it out: it yields { done, of } after each second of the fight. Chance effects never
 * go off on average dice (compareTalent's notes name them). spec: as createRange. skills: fight()'s list, or a function that gets
 * the range and returns what fight() takes.
 */
export function* averageFightSteps(spec, seconds = 60, skills = []) {
  const R = createRange(spec);
  calm(R);
  const mult = R.world.internals.P.combat.critMult, each = R.auto(typeof skills === 'function' ? skills(R) : skills), mine = new Set(R.targets);
  let total = 0, seen = null;
  for (let s = 0; s < seconds; s++) {
    R.run(1, each);
    const fresh = [];
    for (const h of R.hits()) { if (h === seen) break; fresh.push(h); }
    if (fresh.length) seen = fresh[0];
    for (const h of fresh) if (mine.has(h.dst)) total += averageHit(h, mult);
    yield { done: s + 1, of: seconds };
  }
  return { seconds, total, dps: total / seconds };
}
/** Run a stepped job (averageFightSteps, compareTalentSteps) to its end at once. */
export function finish(steps) {
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** Make a `when` true before the skill is used. Returns the parts that cannot be set up here, as text. */
function setUp(R, when) {
  const C = R.world.internals, K = C.combat, p = R.hero, t = R.world.get(R.targets[0]), now = R.world.tick, missing = [];
  const auraDef = (id) => {
    let found = null;
    const walk = (o) => { if (!o || typeof o !== 'object' || found) return; if (o.type === 'aura' && o.aura && o.aura.id === id) { found = o.aura; return; } for (const v of Object.values(o)) walk(v); };
    for (const k of p.known) walk(C.data.ability(p, k));
    return found;
  };
  for (const [k, v] of Object.entries(when || {})) {
    let done = true;
    if (k === 'selfHpBelow') p.hp = Math.max(1, Math.floor(p.hpMax * v * 0.9));
    else if (k === 'opener' || k === 'stealthed') { const f = ((C.data.abilities.inkblade_fade || {}).effects || []).find((x) => x.type === 'aura'); if (f) K.applyAura(p, p, f.aura, {}); else done = false; }
    else if (k === 'targetAura' || k === 'selfAura') { const d = auraDef(v); if (d) K.applyAura(p, k === 'selfAura' ? p : t, d, {}); else done = false; }
    else if (k === 'targetHeld' || k === 'targetSnared' || k === 'targetRooted') {
      if (v) t.auras.push({ id: 'range_held', src: p.id, ab: null, stacks: 1, startTick: now, until: null, nextTick: null, absorb: 0, data: {}, def: { id: 'range_held', name: 'Held', kind: 'debuff', flags: ['root', 'slow'], noRootBreak: true } });
    } else if (k === 'inCombatFor' || k === 'combatUnder') { p.inCombat = true; p.lastCombat = now; p.combatSince = k === 'inCombatFor' ? now - v * TICK_HZ : now; }
    else if (k === 'cooling') p.cd[v] = now + 600 * TICK_HZ;
    else if (['targetCasting', 'attackerAura', 'attackerTrait', 'absorbUsed', 'holderIsCaster', 'melee'].includes(k) || (k === 'solo' && v === false)) done = false;
    if (!done) missing.push(whenText({ [k]: v }));
  }
  return missing;
}
// an effect's or a skill's id as words: 'mender_brand' -> 'Brand'
const idText = (id) => String(id).replace(/^(b2|warden|mender|scribe|wayfinder|inkblade)_/, '').replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
function whenText(w) {
  const pct = (v) => `${Math.round(v * 100)}%`;
  const say = { targetHpBelow: (v) => `target under ${pct(v)} health`, selfHpBelow: (v) => `you under ${pct(v)} health`, opener: () => 'from stealth', stealthed: () => 'from stealth',
    targetAura: (v) => `target has ${idText(v)}`, selfAura: (v) => `you have ${idText(v)}`, attackerAura: (v) => `the attacker has ${idText(v)}`, attackerTrait: (v) => `the attacker is ${v}`, targetCasting: () => 'target casting',
    targetHeld: () => 'target held', targetSnared: () => 'target rooted or slowed', targetRooted: () => 'target rooted', targetTrait: (v) => `target is ${v}`,
    targetBeyond: (v) => `target past ${v / 16} tiles`, targetWithin: (v) => `target within ${v / 16} tiles`, inCombatFor: (v) => `${v} s into a fight`, combatUnder: (v) => `first ${v} s of a fight`,
    still: (v) => `standing still ${v} s`, targetAlone: () => 'target alone', targetIsSelf: (v) => (v ? 'cast on yourself' : 'cast on a friend'), resAbove: (v) => `resource at ${v} or more`, cooling: (v) => `${idText(v)} on cooldown`,
    solo: (v) => (v ? 'no friend near' : 'with a friend near'), levelAtLeast: (v) => `level ${v} or more` };
  return Object.entries(w).filter(([k]) => k !== 'fromSelf').map(([k, v]) => (say[k] ? say[k](v) : `${k} ${v}`)).join(', ');
}

/** One skill used once (auto: 15 s of auto attacks; sit.repeat: that many times in a row) in one situation, on average dice. */
function measure(spec, id, sit) {
  const when = sit.when || {}, data = spec.content.abilities[id] || ((spec.content.builds2 || {}).abilities || {})[id] || {};
  const need = data.requires || {}, low = when.targetHpBelow || need.targetHpBelow || null;
  const R = createRange({ ...spec, force: true, targets: { ...sit.targets, ...(when.targetTrait ? { traits: [when.targetTrait] } : {}), ...(low ? { hold: low * 0.6 } : {}) } });
  calm(R);
  const C = R.world.internals, K = C.combat, p = R.hero, t = R.world.get(R.targets[0]), out = {};
  const ab = id === 'auto' ? null : C.data.ability(p, id), r = ab ? K.abRange(p, ab) : null;
  let d = distPx(p, t);
  if (r && ab.target === 'enemy') d = Math.max(r.min ? r.min + 8 : 0, Math.min(d, r.max - 8));
  else if (ab && (ab.area || (ab.effects || []).some((f) => f.object)) && ab.target !== 'ground') d = Math.min(d, 24);      // around her: step in
  if (when.targetBeyond) d = Math.max(d, when.targetBeyond + 8);
  if (when.targetWithin) d = Math.min(d, Math.max(12, when.targetWithin - 8));
  const shift = Math.round((d - distPx(p, t)) * SUB);
  for (const x of R.targets) { const m = R.world.get(x); m.spawn.x += shift; m.x = m.spawn.x; }
  R.run(Math.max(0.5, (when.still || 0) + 0.1));
  const missing = setUp(R, when);
  if (need.stealthed && !when.opener && !when.stealthed) setUp(R, { stealthed: true });
  if (p.res) p.res.cur = p.res.max;
  if (C.data.classes[p.cls].combo) p.combo = { target: t.id, n: 3, until: R.world.tick + 400 };      // 3 Ink Marks on the target
  let healing = 0, shield = 0;
  const note = (ev) => {
    for (const e of ev) if (e.type === 'heal' && e.src === p.id && e.ability !== 'leech') healing += e.amount + e.overheal;
    shield = Math.max(shield, p.auras.reduce((v, a) => v + (a.absorb || 0), 0));
  };
  if (ab) {
    const c = K.costOf(p, ab, t);
    let duration = 0, copies = 0;
    const walk = (o) => { if (!o || typeof o !== 'object') return; if (typeof o.duration === 'number') duration += o.duration; if (o.object && o.object.max) copies = Math.max(copies, o.object.max); for (const v of Object.values(o)) walk(v); };
    walk(ab.effects);
    Object.assign(out, { cost: c ? c.amount : 0, castTime: K.castTimeOf(p, ab, t), cooldown: ab.cooldown || 0, charges: ab.charges || 1, range: r ? r.max : 0, radius: (ab.area && ab.area.radius) || 0, duration, copies });
    R.world.enqueue(p.id, { t: 'cast', ability: id, target: t.id });
    const ev = R.step(), f = ev.find((e) => e.type === 'cast_fail' && e.src === p.id);
    if (f) return { failed: f.reason, missing };
    note(ev);
  } else R.world.enqueue(p.id, { t: 'attack', id: t.id });
  const busy = () => p.cast || p.forced || R.world.state.proj.length || R.world.state.ents.some((o) => (o.kind === 'object' && o.owner === p.id) || (o.auras || []).some((a) => a.src === p.id && a.nextTick != null));
  let left = ab && sit.repeat ? sit.repeat - 1 : 0;
  for (let i = 0; i < COMPARE_SECONDS * TICK_HZ * (sit.repeat ? 4 : 1); i++) {
    if (ab) p.autoOn = false;
    if (left && !p.cast && !p.forced && R.world.tick + 1 >= p.gcdUntil && K.cdReady(p, ab)) {
      if (p.res) p.res.cur = p.res.max;
      R.world.enqueue(p.id, { t: 'cast', ability: id, target: t.id });
      left--;
    }
    note(R.step());
    if (ab && i > 5 && !left && !busy()) break;
  }
  const mult = C.P.combat.critMult, hits = R.hits().filter((h) => (id === 'auto') === (h.skill === 'auto')).reverse();
  const direct = hits.find((h) => !h.periodic) || hits[0];
  out.hit = direct ? direct.exact : 0; out.critChance = direct ? direct.critChance : 0;
  out.total = hits.reduce((s, h) => s + averageHit(h, mult), 0);
  out.healing = healing; out.shield = shield;
  return { out, missing };
}

/**
 * What one talent change does to every skill: compareTalent({ content, cls, level, ranks | build, passives, gear }, change, { skills }).
 * change: { node, ranks (default +1) } | { passive: id, on (true) }; `remove: { node: ranks }` takes points out in the same go.
 * Every skill is really used in fresh sandboxes, before and after, against one target and a pack of three, plus each
 * situation the talent names ("target under 35% health"). Average dice: middle rolls, no misses, crits by their chance.
 * Returns { name, text, legal, changed, summary, skills: [{ id, name, changed, changes: [{ what, before, after, change, when }] }], notes, ranks }.
 */
export function compareTalent(spec, change, opts = {}) { return finish(compareTalentSteps(spec, change, opts)); }
/** The same, a step at a time (one skill in one situation, before and after): yields { done, of }. */
export function* compareTalentSteps(spec, change, { skills = null } = {}) {
  const probe = createRange({ ...spec, force: true }), D = probe.world.internals.data;
  const ranks = probe.ranks, passives = probe.hero.known.filter((id) => probe.passivePicks().includes(id));
  const next = { ...ranks }, nextPass = new Set(passives);
  let name, text = '';
  for (const [id, n] of Object.entries(change.remove || {})) next[id] = Math.max(0, (next[id] || 0) - n);
  if (change.node) {
    const n = D.b2Index[change.node];
    if (!n || n.cls !== spec.cls) throw new Error(`compareTalent: no talent ${change.node}`);
    const r = Math.max(0, Math.min(n.maxRanks, change.ranks != null ? change.ranks : (next[n.id] || 0) + 1));
    next[n.id] = r; name = n.name;
    text = String(n.text || '').replace(/\{r\*([\d.]+)\}/g, (_, k) => String(Math.round(Math.max(1, r) * k * 100) / 100));
  } else {
    const a = D.abilities[change.passive];
    if (!a || !probe.passivePicks().includes(a.id)) throw new Error(`compareTalent: no passive ${change.passive}`);
    name = a.name; text = a.text || '';
    for (const p of spec.content.builds2.skillPicks[spec.cls] || []) if (p.options.includes(a.id)) for (const o of p.options) if (change.on !== false || o === a.id) nextPass.delete(o);
    if (change.on !== false) nextPass.add(a.id);
  }
  const legal = probe.world.internals.b2.legal(probe.hero, next);
  const { build, ...rest } = spec;
  const A = { ...rest, ranks, passives }, B = { ...rest, ranks: next, passives: [...nextPass] };
  // what the rules themselves gained or lost: the situations to try, and what these uses cannot show
  const rules = (s) => {
    const h = createRange({ ...s, force: true }), i = h.world.internals.data.talentInfo(h.hero);
    return [...i.mods, ...i.procs, ...[...i.scripts].map((script) => ({ script })), ...i.grants.map((grant) => ({ grant })), ...Object.values(i.patches).flat().map((p) => ({ patch: p.id, with: p }))];
  };
  const ra = rules(A).map((x) => JSON.stringify(x)), rb = rules(B).map((x) => JSON.stringify(x));
  const diff = [...ra.filter((x) => !rb.includes(x)), ...rb.filter((x) => !ra.includes(x))].map((x) => JSON.parse(x));
  const sits = [{ targets: { kind: 'single' }, text: null }, { targets: { kind: 'pack', count: 3 }, text: 'three targets' }];
  for (const d of diff) if (d.when && !sits.some((s) => JSON.stringify(s.when) === JSON.stringify(d.when))) sits.push({ targets: { kind: 'single' }, when: d.when, text: whenText(d.when) });
  if (diff.some((d) => d.stat === 'openerBonus')) sits.push({ targets: { kind: 'single' }, when: { opener: true }, text: 'from stealth' });
  // a special rule or a set-off effect often counts uses (every 4th Inkbolt, Momentum): use the skill several times too
  if (diff.some((d) => d.script || d.on)) sits.push({ targets: { kind: 'single' }, repeat: 6, text: 'used 6 times in a row' });
  const notes = new Set();
  if (!legal) notes.add('These points do not fit the talent rules as they stand (points, tiers, forks or keystones): free some first.');
  for (const d of diff) {
    if (d.on && d.chance != null && d.chance < 1) notes.add(`Has a ${Math.round(d.chance * 100)}% chance effect, which the average dice ${d.chance > 0.5 ? 'always' : 'never'} set off here: run a fight to see it.`);
    if (['damageTaken', 'dodge', 'parry', 'block', 'absorb'].includes(d.on) || DEFENCE.includes(d.stat)) notes.add('Part of it protects you: run a fight with targets that hit back.');
    if (['hit', 'cast', 'heal', 'periodic'].includes(d.on)) notes.add('Part of it is set off by using your skills and may help a different skill or your resource: run a fight to see it.');
    if (d.on === 'crit') notes.add('Part of it is set off by critical hits, which the average dice count but never roll: run a fight to see it.');
    if (d.stat && !SHOWN.includes(d.stat) && !DEFENCE.includes(d.stat)) notes.add(`It changes ${STAT_TEXT[d.stat] || d.stat}, which this comparison does not measure.`);
    if (d.grant && D.abilities[d.grant]) notes.add(`It teaches ${D.abilities[d.grant].name}, which the range already has unlocked.`);
    if (d.on === 'kill') notes.add('Part of it works when a foe dies: range targets never die.');
    if (d.script) notes.add('Part of it is a special rule that these uses may not show: run a fight to see it.');
  }
  const same = (p, q) => Math.abs(p - q) <= 1e-6 * Math.max(1, Math.abs(p));
  const ids = skills || [...probe.skills(), 'auto'], of = ids.length * sits.length;
  let done = 0;
  function* rowOf(id) {
    const changes = [];
    let failed = null;
    for (const s of sits) {
      const x = measure(A, id, s), y = measure(B, id, s);
      yield { done: ++done, of };
      for (const m of [...x.missing, ...y.missing]) notes.add(`Not tried: ${m}.`);
      if (x.failed || y.failed) {
        if (!x.failed !== !y.failed) changes.push({ what: 'usable', before: !x.failed, after: !y.failed, change: null, when: s.text });
        else if (!s.text) failed = x.failed;
        continue;
      }
      for (const k of s.repeat ? ['total', 'healing'] : METRICS) {
        const p = x.out[k] ?? 0, q = y.out[k] ?? 0;
        if (same(p, q) || (s.text && (!s.repeat || k !== 'total') && changes.some((c) => c.what === k && c.when === null && same(c.before, p) && same(c.after, q)))) continue;
        changes.push({ what: k, before: p, after: q, change: p ? q / p - 1 : null, when: s.text });
      }
    }
    return { id, name: id === 'auto' ? 'Auto attack' : D.abilities[id].name, changed: changes.length > 0, changes, ...(failed ? { notTried: failed } : {}) };
  }
  if (!diff.length) notes.add('This is the build you already have: nothing is added or taken away.');
  const list = [];
  for (const id of ids) list.push(yield* rowOf(id));
  const hit = list.filter((r) => r.changed);
  for (const d of diff) if (d.patch && D.abilities[d.patch] && !hit.some((r) => r.id === d.patch)) notes.add(`It edits ${D.abilities[d.patch].name} in a part this comparison does not measure.`);
  for (const r of list) if (r.notTried) notes.add(`${r.name} could not be used in the test (${r.notTried}).`);
  const summary = hit.length ? `${name} changes ${hit.map((r) => r.name).join(', ')}.`
    : `${name} changes nothing measured here: no damage, crit, healing, shield, cost, cast time, cooldown, range or duration moved on ${skills ? 'the skills asked about' : 'any skill'}.${notes.size ? ' See the notes.' : ''}`;
  return { name, text, legal, changed: hit.length > 0, summary, skills: list, notes: [...notes], ranks: { before: ranks, after: next } };
}
