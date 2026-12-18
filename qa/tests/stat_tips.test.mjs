// Hover help for the Character sheet (backlog 178, src/ui/stat_tips.js): every number in a tip is held against the running
// sim for all five classes, and every skill explains itself wherever it is shown.
import { assert, eq, newWorld } from './_helpers.mjs';
import { buildViewModel } from '../../src/core/viewmodel.js';
import { buildHudModel } from '../../src/ui/uivm.js';
import { statTip, statNumbers, statRegion, statCard, spellPowerSkill, STAT_KEYS } from '../../src/ui/stat_tips.js';
import { abilityInfo, abilityTooltip, setGameData, resetGameData, setAbilityContent, setItems } from '../../src/ui/gamedata.js';
import { CLASSES } from '../../src/data/classes.js';
import { pickSlots } from '../../src/ui/talents2.js';
import { hudLayout } from '../../src/ui/layout.js';
import { readFileSync } from 'node:fs';

const CLS = Object.keys(CLASSES);
const near = (a, b, d, what) => assert(Math.abs(a - b) <= d, `${what}: tip ${a}, sim ${b}`);
/** A hero in a real world; model() is what the Character sheet is drawn from; add(stat, n) gives n points the way an elixir does. */
function hero(cls, level = 1) {
  const { world, content } = newWorld(5);
  setItems(content.items);
  const id = world.addPlayer({ name: 'Ash', cls, zone: 'valley', x: 6, y: 33, level });
  const e = world.state.ents.find((u) => u.id === id);
  const recalc = () => world.setTalents(id, { ...e.talents });
  const add = (stat, n) => { e.auras.push({ id: `t_${stat}_${n}`, src: id, stacks: 1, startTick: 0, until: 1e9, def: { name: 't', mods: [{ stat, add: n }] } }); recalc(); e.hp = e.hpMax; };
  const model = () => { const snap = world.snapshot(); return buildHudModel(buildViewModel(snap, id, {}), snap, { state: {} }); };
  return { world, content, id, e, add, model, recalc };
}
const nums = (s) => (s.match(/\d+(\.\d+)?/g) || []).map(Number);

export const tests = [
  {
    name: 'stat tips: one more point of each stat changes Health, Mana, Attack power and Spell power by what the tip says (five classes, levels 1, 12 and 40)',
    fn() {
      for (const cls of CLS) for (const level of [1, 12, 40]) {
        const o = hero(cls, level), N = statNumbers(o.model()), at = `${cls} ${level}`;
        const was = () => ({ hp: o.e.hpMax, mana: o.e.res.kind === 'mana' ? o.e.res.max : 0, ap: o.e.derived.ap, sp: o.e.derived.sp });
        const a = was();
        near(N.hpFromSta + (o.e.hpMax - N.hpFromSta), o.e.hpMax, 0, at);
        for (const [stat, want] of [['sta', { hp: N.hpPerSta }], ['int', { mana: N.manaPerInt, sp: N.spPerInt }], [N.apStat, { ap: N.apPer }], [N.apStat === 'str' ? 'agi' : 'str', {}], ['spi', {}]]) {
          const b = was(); o.add(stat, 10); const c = was();
          for (const k of ['hp', 'mana', 'ap', 'sp']) near(10 * (want[k] || 0), c[k] - b[k], 0.51, `${at} +10 ${stat} ${k}`);
        }
        assert(a.hp < o.e.hpMax, 'changed');
      }
    },
  },
  {
    name: 'stat tips: Mana and Focus come back at the rate the tip says, in a fight and out; a Health word (x1.1) is counted',
    fn() {
      for (const cls of ['mender', 'scribe', 'wayfinder', 'inkblade']) {
        const o = hero(cls, 12), N = statNumbers(o.model());
        const rate = (fight) => { o.e.res.cur = 0; o.e.combatEnd = 0; for (let i = 0; i < 20; i++) { o.e.inCombat = fight; o.world.internals.combat.tickUnit(o.e); } return o.e.res.cur; };
        near(N.regenRest, rate(false), 0.01, `${cls} resting`); near(N.regenFight, rate(true), 0.01, `${cls} in a fight`);
      }
      const o = hero('warden', 12);
      o.e.auras.push({ id: 'w', src: o.id, stacks: 1, startTick: 0, until: 1e9, def: { name: 'w', mods: [{ stat: 'maxHp', mul: 1.1 }] } }); o.recalc();
      near(statNumbers(o.model()).hpPerSta, 11, 0.02, '10 x 1.1');
    },
  },
  {
    name: 'stat tips: armor, dodge and Attack power against real blows: a foe of your level, and your own swing',
    fn() {
      for (const cls of CLS) {
        const o = hero(cls, 10), C = o.world.internals, e = o.e;
        const foe = o.world.state.ents.find((u) => u.kind === 'mob' && !u.dead && u.mob && !(u.mob.traits || []).length && !u.mob.elite);
        foe.zone = e.zone; foe.x = e.x; foe.y = e.y + 256; foe.level = 10; e.dir = 'down'; o.world.step();
        // armor: the share a plain blow loses (the biggest of 60: the Warden's shield halves some)
        e.hpMax = e.hp = 1e7;
        const blow = (avoidable) => { const h = e.hp; C.combat.dealDamage(foe, e, 10000, { school: 'physical', melee: true, canCrit: false, avoidable }); return h - e.hp; };
        const taken = Math.max(...Array.from({ length: 60 }, () => blow(false)));
        near(statNumbers(o.model()).armorCut, 1 - taken / 10000 / C.stats.mod(e, 'damageTaken', { attacker: foe, ability: 'auto', school: 'physical' }).mul, 0.0002, `${cls} armor`);
        // dodge: of 4000 blows from the front, how many more come to nothing with 500 more Agility (misses and parries stay)
        const front = () => { e.hpMax = e.hp = 1e9; foe.x = e.x; foe.y = e.y + 256; e.dir = 'down'; let n = 0; for (let i = 0; i < 4000; i++) if (!blow(true)) n++; return n / 4000; };
        const n0 = statNumbers(o.model()).dodge, f0 = front(); o.add('agi', 500);
        const N = statNumbers(o.model()); near(N.dodge - n0, front() - f0, 0.03, `${cls} dodge from 500 Agility`); assert(N.dodge - n0 > 0.2, 'a real difference');
        // Attack power on your own swing: the weapon's roll taken away
        e.weapon = { ...e.weapon, main: { ...e.weapon.main, min: 0, max: 0 } };
        if (N.speed) eq(N.speed, e.weapon.main.speed, `${cls} weapon speed`);
        near(N.apPerSec * e.weapon.main.speed, C.combat.rawAmount(e, foe, { weapon: 1 }, {}), 0.001, `${cls} Attack power in a swing`);
        // the named spell really takes that share of Spell power
        if (N.spSkill) { const id = CLASSES[cls].abilities[0].id, fx = C.content.abilities[id].effects.find((f) => f.coef), raw = () => C.combat.rawAmount(e, foe, { ...fx, amount: 0 }, {}); const r0 = raw(), sp = e.derived.sp; e.derived.sp += 100; near(100 * N.spSkill.k, raw() - r0, 0.001, `${cls} Spell power in ${N.spSkill.name}`); e.derived.sp = sp; }
      }
    },
  },
  {
    name: 'stat tips words: one or two sentences, the hero\'s own numbers, "Does nothing" exactly where it is true, no long dashes',
    fn() {
      const idle = { warden: ['int', 'spi', 'sp'], wayfinder: ['str', 'int', 'spi', 'sp'], inkblade: ['str', 'int', 'spi', 'sp'], mender: [], scribe: [] };
      for (const cls of CLS) {
        const o = hero(cls, 12), m = o.model(), N = statNumbers(m), T = Object.fromEntries(STAT_KEYS.map((k) => [k, statTip(k, m)]));
        for (const k of STAT_KEYS) {
          const t = T[k]; assert(t && t.title && t.body && t.body.length < 260, `${cls} ${k}`);
          const n = t.body.replace(/\d\.\d/g, '').split(/[.](?:\s|$)/).filter(Boolean).length; assert(n <= 2, `${cls} ${k}: ${n} sentences: ${t.body}`);
          assert(!/[–—]|NaN|undefined|Infinity/.test(t.title + t.body + t.right), `${cls} ${k}: ${t.body}`);
          eq(/^Does nothing/.test(t.body), idle[cls].includes(k), `${cls} ${k}: ${t.body}`);
        }
        assert(nums(T.sta.body).includes(o.e.hpMax) && nums(T.sta.body).includes(o.e.stats.sta), T.sta.body);
        assert(nums(T.crit.body).includes(Math.round(o.e.derived.crit * 1000) / 10), T.crit.body);
        eq(!!spellPowerSkill(cls), CLASSES[cls].spPerInt > 0, `${cls} spell power users`);
        // nothing claims a stat is idle that the sim still reads: more of it changes neither bars nor derived numbers
        for (const k of idle[cls].filter((q) => q !== 'sp')) { const b = JSON.stringify([o.e.hpMax, o.e.res.max, o.e.derived]); o.add(k, 25); eq(JSON.stringify([o.e.hpMax, o.e.res.max, o.e.derived]), b, `${cls} ${k} is idle`); }
        assert(N.armorCut > 0 && N.armorCut < 0.6, 'armor');
      }
    },
  },
  {
    name: 'stat tips rows: hover on a PC; on a phone a tap pins the card, again closes it, Next walks all eleven',
    fn() {
      const o = hero('mender', 5), m = o.model(), g = { outline() {}, }, st = { itemPick: null };
      const draw = (touch) => { const R = []; STAT_KEYS.forEach((k, i) => statRegion({}, { g, L: { touch } }, m, st, R, k, { x: 0, y: i * 11, w: 90, h: 11 })); return R; };
      const pc = draw(false); eq(pc.length, 11); assert(pc.every((r) => r.tip.body)); pc[0].on(); eq(st.itemPick, null, 'a click on a PC changes nothing');
      draw(true)[0].on(); eq(st.itemPick.key, 'sta');
      const seen = [];
      for (let i = 0; i < 11; i++) statCard({}, { g, L: { touch: true } }, m, st, [], (c, e, s, r, tip, x, y, label, on) => { seen.push(tip.title); eq(label, 'Next'); on(); }, 0, 0);
      eq(new Set(seen).size, 11); eq(st.itemPick.key, 'sta'); draw(true)[0].on(); eq(st.itemPick, null, 'tapped again: closed');
    },
  },
  {
    name: 'skill tips: every skill a class can have explains itself, with the hero\'s numbers on the bar, the sheet, the talents window and at the trainer',
    fn() {
      const { content } = newWorld(5);
      resetGameData(); setGameData({ classes: content.classes, abilities: content.abilities, talents: content.talents }); setAbilityContent(content.abilities, content.mobAbilities);
      for (const cls of CLS) {
        const ids = new Set([...CLASSES[cls].abilities.map((a) => a.id), ...pickSlots(cls).filter((s) => s.ready).flatMap((s) => s.options)]);
        assert(ids.size >= 8, `${cls} skills ${ids.size}`);
        for (const id of ids) {
          const a = abilityInfo(id); assert(a && a.name, `${id} is known to the UI`);
          const t = abilityTooltip(a, 40, CLASSES[cls].resource.kind, { level: 40, ap: 100, sp: 100, crit: 0.05, hpMax: 900, weapon: { min: 20, max: 30, speed: 2 } });
          assert(t && t.title && (t.body || t.lines.length), `${id} explains itself`); assert(!/[{}]|undefined|NaN/.test(t.body + t.lines.join('')), `${id}: ${t.body}`);
        }
      }
      const src = (f) => readFileSync(new URL(`../../src/ui/${f}`, import.meta.url), 'utf8');
      for (const f of ['hud.js', 'menus.js', 'skin_windows.js', 'talents2.js', 'dialog.js']) for (const call of src(f).match(/abilityTooltip\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g) || []) assert(/liveStats\(m\)/.test(call), `${f}: ${call} uses the hero's numbers`);
      resetGameData();
      assert(hudLayout({}).bar.length === 8);
    },
  },
];
