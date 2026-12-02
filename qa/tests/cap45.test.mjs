// Cap 45 (stage 3, Lampfall and the Lampblack Mine; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 4, Scott's 24 h
// default applied 2026-11-29): the XP curve to 45, a hero levelling 40 to 45 and then filling Renown again (a hero saved
// at 40 with Renown XP gets it back as character XP), five more build points per named build (src/data/builds2_cap45.js),
// the level 45 skill pick (src/data/builds2_l45.js: every option does what its text says, the strip keeps five slots, no
// side pushes a named build under 6 s, Oathbreaker included), and affix tier 11 (ilvl 41 to 45). The fight gate is
// qa/sim/builds2.mjs (every build at every level to 45). Keeper (professions to 300): qa/tests/keeper.test.mjs.
import { assert, eq } from './_helpers.mjs';
import { duelWorld, addMob, stepN, fixtureContent } from '../sim/_fixtures.mjs';
import { createWorld } from '../../src/sim/index.js';
import { PROGRESSION } from '../../src/data/progression.js';
import { RENOWN } from '../../src/data/renown.js';
import { BUILDS2, SKILL_PICKS, B2_ABILITIES, PICK_LEVELS, RULES } from '../../src/data/builds2.js';
import { PAST_40 } from '../../src/data/builds2_cap45.js';
import { PICKS_45, L45_ABILITIES, PICK_45_OF } from '../../src/data/builds2_l45.js';
import { AFFIXES, AFFIX_TIER_TOP, DROP_RULES, affixTier } from '../../src/data/items.js';
import { rollAffixes } from '../../src/sim/loot.js';
import { createRng } from '../../src/sim/rng.js';
import { pickSlots, keystoneSlots as uiKeystoneSlots, L45_PICKS_FROM } from '../../src/ui/talents2.js';
import { xpToNext as uiXpToNext, MAX_LEVEL as UI_MAX } from '../../src/ui/gamedata.js';
import { renownWaitText } from '../../src/ui/menus.js';
import { runBuild, NAMED_ALL } from '../sim/builds2.mjs';

const CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];
const EM = String.fromCharCode(0x2014);
// BRIEF section 4 (the plan's curve): 4 x kill XP x target minutes, rounded to tens; minutes 36 + 0.8 x (L - 30) past 30
const minutes = (L) => (L <= 30 ? 20 + (L - 14) : 36 + 0.8 * (L - 30));
const formula = (L) => Math.round((4 * (20 + 4 * L) * minutes(L)) / 10) * 10;
const close = (a, b, msg) => assert(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

/** A Builds 2 hero of `cls` at `level` with the class's first named build's picks taken up to `upto`. */
function hero(cls, level, { upto = 30, pick45 = null, x = 10, y = 15 } = {}) {
  const d = duelWorld({ cls, level, x, y, learnAll: false, builds2: true });
  d.p.build.firstKill = true;
  const b = BUILDS2[cls].builds[0];
  for (const lv of PICK_LEVELS) if (lv <= upto && b.picks[lv]) d.C.b2.pick(d.p, { level: lv, ability: b.picks[lv] });
  if (pick45) assert(d.C.b2.pick(d.p, { level: 45, ability: pick45 }), `${pick45} picked`);
  d.C.stats.recalc(d.p);
  stepN(d.world, 30);   // so "stood still for 1 s" can be true
  return d;
}
const dmgMul = (d, ctx) => d.C.stats.mod(d.p, 'damageDone', ctx).mul;

export const tests = [
  {
    name: 'cap 45: maxLevel 45 or past it; XP to next for 40 to 44 is 31,680 / 32,970 / 34,290 / 35,640 / 37,000 and matches the formula; 1 to 39 unchanged',
    fn() {
      assert(PROGRESSION.maxLevel >= 45, 'cap 45 or past it (50 since cap 50 stage 4, qa/tests/cap50.test.mjs)');
      eq([40, 41, 42, 43, 44].map((L) => PROGRESSION.xpToNext[L]).join(), '31680,32970,34290,35640,37000');
      for (let L = 15; L < 45; L++) eq(PROGRESSION.xpToNext[L], formula(L), `xp to next at ${L}`);
      eq([35, 36, 37, 38, 39].map((L) => PROGRESSION.xpToNext[L]).join(), '25600,26760,27960,29170,30410', '35 to 39 unchanged');
      eq(PROGRESSION.xpToNext.length, PROGRESSION.maxLevel, 'no entry past the cap (44 at cap 45, 49 at cap 50)');
      eq(PROGRESSION.renown.xpToNext, 19200, 'Renown rank size stays 19,200 (decision 9)'); eq(RENOWN.xpToNext, 19200);
      eq(UI_MAX, PROGRESSION.maxLevel, 'the UI fallback table knows the cap');
      for (let L = 1; L <= UI_MAX; L++) eq(uiXpToNext(L), L >= UI_MAX ? 0 : PROGRESSION.xpToNext[L], `ui xp to next at ${L}`);
    },
  },
  {
    name: 'cap 45: xpAtLevel is the running total, 478,250 at 40 and 649,830 at 45; the stage holds 171,580 XP and 228 target minutes',
    fn() {
      const A = PROGRESSION.xpAtLevel;
      eq(A.length, PROGRESSION.maxLevel + 1, 'index 0 to the cap');
      let sum = 0;
      for (let L = 1; L <= 45; L++) { eq(A[L], sum, `cumulative at ${L}`); sum += PROGRESSION.xpToNext[L] || 0; }
      eq(A[40], 478250, '40 unchanged'); eq(A[35], 338350, '35 unchanged');
      eq([41, 42, 43, 44, 45].map((L) => A[L]).join(), '509930,542900,577190,612830,649830');
      eq(A[45] - A[40], 171580, 'the stage holds 171,580 XP');
      eq(Math.round([40, 41, 42, 43, 44].reduce((s, L) => s + minutes(L), 0)), 228, '228 target minutes');
    },
  },
  {
    name: 'cap 45: a hero at 40 (the old cap) levels 40 to 45 one level at a time on character XP (to the cap 50 since stage 4: qa/tests/cap50.test.mjs covers the overflow); gold kept',
    fn() {
      const { world: w, pid, p } = duelWorld({ cls: 'wayfinder', level: 40 });
      p.gold = 654;
      const levels = [];
      let total = 0;
      while (p.level < 45) {
        const before = p.level;
        w.grantXp(pid, 2000);
        total += 2000;
        if (p.level < 45) assert(!p.renown || p.renown.xp === 0, `no Renown fill below the cap (level ${p.level})`);
        if (p.level > before) levels.push([p.level, total]);
      }
      eq(levels.map(([L]) => L).join(), '41,42,43,44,45', 'one level at a time');
      for (const [L, t] of levels) assert(t >= PROGRESSION.xpAtLevel[L] - PROGRESSION.xpAtLevel[40] && t - 2000 < PROGRESSION.xpAtLevel[L] - PROGRESSION.xpAtLevel[40], `reached ${L} at its cumulative XP`);
      eq(p.xp, total - 171580, 'past 45 the rest is character XP toward 46 (cap 50)');
      assert(!p.renown || p.renown.xp === 0, 'nothing to Renown at 45 now');
      eq(p.gold, 654, 'gold kept');
    },
  },
  {
    name: 'cap 45 (Renown resume): a hero saved at 40 with 9,000 Renown XP and two ranks gets 9,000 character XP, keeps the ranks, and waits for the cap',
    fn() {
      const save = { level: 2, xp: 9000, pending: 1, picks: ['stat_agi'], glow: false, stats: { agi: 1 } };
      const w = createWorld({ seed: 45, content: fixtureContent() });
      const id = w.addPlayer({ name: 'Forty', cls: 'inkblade', level: 40, xp: 0, gold: 77, renown: save });
      const p = w.get(id);
      eq(p.level, 40, 'still 40 (9,000 is short of 31,680)');
      eq(p.xp, 9000, 'partial Renown became character XP 1:1');
      eq(p.renown.xp, 0); eq(p.renown.level, 2, 'the ranks are kept'); eq(p.renown.stats.agi, 1, 'its +1% stays');
      eq(p.renown.pending, 1, 'a pending pick stays spendable below the cap');
      eq(p.gold, 77);
      const hud = w.internals.hud.build(p);
      assert(hud.xp.renown && hud.xp.renown.waiting, 'Renown waits below the cap');
      eq(hud.xp.need, 31680);
      assert(new RegExp(`reach level ${PROGRESSION.maxLevel}`).test(renownWaitText(hud.xp.renown)), 'the waiting note names the cap');
      w.grantXp(id, 31680 - 9000 + 50);
      eq(p.level, 41, 'levels to 41'); eq(p.xp, 50); eq(p.renown.xp, 0, 'no Renown below the cap');
    },
  },
  {
    name: 'cap 45: every named build spends 45 points by 45 (five more for 41 to 45 on its own tracks), all legal, keystones within the slots at every level',
    fn() {
      for (const cls of CLASSES) for (const b of BUILDS2[cls].builds) {
        assert(b.path.length >= 45, `${b.id} 45 points or more (50 since cap 50)`);
        eq(b.path.slice(40, 45).join(), PAST_40[b.id].join(), `${b.id}: the cap 45 points at 41 to 45`);
        eq(PAST_40[b.id].length, 5, `${b.id}: five cap 45 points`);
        for (const id of PAST_40[b.id]) assert(b.tracks.some((t) => id.startsWith(`b2_${cls}_${t}_`)) && BUILDS2[cls].nodes[id], `${b.id}: ${id} on its own tracks`);
        for (const L of [41, 43, 45]) {
          const { p, C } = duelWorld({ cls, level: L, learnAll: false, builds2: true });
          for (const id of b.path.slice(0, L)) assert(C.b2.learn(p, { node: id }), `${b.id} L${L}: ${id} (${C.b2.whyNot(p, id)})`);
          eq(C.b2.points(p).free, 0, `${b.id}: no point left at ${L}`);
        }
        let keys = 0;
        b.path.forEach((id, i) => { if (BUILDS2[cls].nodes[id].keystone && !b.path.slice(0, i).includes(id)) keys++; assert(keys <= uiKeystoneSlots(i + 1), `${b.id}: ${keys} keystones at ${i + 1}`); });
      }
    },
  },
  {
    name: 'level 45 pick: every class has a ready pick of two passives on its own axis; every named build suggests one; buy-back is 800 gold; no dashes',
    fn() {
      eq(PICK_LEVELS.includes(45), true, 'PICK_LEVELS');
      eq(RULES.buyBack[45], 800, 'buy-back 800');
      const axes = new Set();
      for (const cls of CLASSES) {
        const p = SKILL_PICKS[cls].find((x) => x.level === 45);
        assert(p && p.ready && p.options.length === 2 && p.axis, `${cls} level 45 pick`);
        eq(p, PICKS_45[cls], `${cls} pick joined once`);
        eq(SKILL_PICKS[cls].filter((x) => x.level === 45).length, 1, `${cls}: one level 45 pick`);
        // no two picks of a class on one axis label
        const labels = SKILL_PICKS[cls].map((x) => x.axis);
        eq(new Set(labels).size, labels.length, `${cls}: every pick has its own axis (${labels.join(' / ')})`);
        axes.add(p.axis);
        for (const id of p.options) {
          const a = B2_ABILITIES[id];
          assert(a && a === L45_ABILITIES[id] && a.learnLevel === 45 && a.cls === cls && a.passive && a.text.startsWith('Passive.'), `${id} data`);
          assert(!a.text.includes(EM) && !a.name.includes(EM), `${id}: no em dash`);
        }
        for (const b of BUILDS2[cls].builds) { assert(p.options.includes(b.picks[45]), `${b.id} suggests a level 45 pick`); eq(b.picks[45], PICK_45_OF[b.id]); }
      }
      eq(axes.size, 5, 'five axes');
    },
  },
  {
    name: 'level 45 pick: opens at 45, not 44; a pick teaches the passive (no bar slot); the other side is bought back for 800 gold',
    fn() {
      const lo = hero('scribe', 44);
      assert(!lo.C.b2.picksOpen(lo.p).some((x) => x.level === 45), 'not before 45');
      const { p, C } = hero('scribe', 45);
      assert(C.b2.picksOpen(p).some((x) => x.level === 45), 'open at 45');
      const bar0 = JSON.stringify(p.bar);
      assert(C.b2.pick(p, { level: 45, ability: 'scribe_steady_desk' }), 'pick Steady Desk');
      assert(p.known.includes('scribe_steady_desk'), 'known');
      eq(JSON.stringify(p.bar), bar0, 'a passive does not take a bar slot');
      eq(C.b2.picksOpen(p).some((x) => x.level === 45), false, 'taken');
      const offer = C.b2.trainOffer(p).find((x) => x.ability === 'scribe_walking_script');
      assert(offer && offer.cost === 800 && offer.buyBack, 'buy-back offer');
      p.gold = 799; eq(C.b2.buyBack(p, 'scribe_walking_script', null), 'gold');
      p.gold = 800; eq(C.b2.buyBack(p, 'scribe_walking_script', null), '');
      assert(p.known.includes('scribe_walking_script') && p.gold === 0, 'bought');
    },
  },
  {
    name: 'level 45 pick (talents strip): five slots from 40, the 45 pick joins at 40 and the level 6 pick leaves; below 40 nothing changes',
    fn() {
      eq(L45_PICKS_FROM, 40);
      for (const cls of CLASSES) {
        const at = (L) => pickSlots(cls, L).map((x) => x.level).join(',');
        for (const L of [25, 30, 39]) { eq(pickSlots(cls, L).length, 5, `${cls} at ${L}: five slots`); assert(!pickSlots(cls, L).some((x) => x.level === 45) && pickSlots(cls, L).some((x) => x.level === 6), `${cls} at ${L}: 6, not 45 (${at(L)})`); }
        for (const L of [40, 45]) { eq(pickSlots(cls, L).length, 5, `${cls} at ${L}: five slots`); assert(pickSlots(cls, L).some((x) => x.level === 45) && !pickSlots(cls, L).some((x) => x.level === 6), `${cls} at ${L}: 45, not 6 (${at(L)})`); }
        assert(pickSlots(cls).some((x) => x.level === 45) && pickSlots(cls).some((x) => x.level === 6), `${cls}: every slot for lookups`);
      }
    },
  },
  {
    name: 'level 45 pick: Warden Deep Reserve (hold 30 Resolve: 6% less damage taken, Strike +6%) and Quick Temper (spenders cost 15% less)',
    fn() {
      const d = hero('warden', 45, { pick45: 'warden_deep_reserve' });
      d.p.res.cur = 10;
      close(d.C.stats.mod(d.p, 'damageTaken').mul, 1, 'under 30 Resolve: no cut');
      close(dmgMul(d, { ability: 'warden_strike' }), dmgMul(d, { ability: 'warden_hurl_hammer' }), 'under 30: Strike as any skill');
      d.p.res.cur = 40;
      close(d.C.stats.mod(d.p, 'damageTaken').mul, 0.94, 'holding 40: 6% less taken');
      close(dmgMul(d, { ability: 'warden_strike' }) / dmgMul(d, { ability: 'warden_hurl_hammer' }), 1.06, 'holding 40: Strike +6%');
      const q = hero('warden', 45, { pick45: 'warden_quick_temper' });
      const cost = (h, id) => h.C.combat.costOf(h.p, h.C.data.ability(h.p, id), null).amount;
      const base = hero('warden', 45);
      eq(cost(base, 'warden_strike'), 20); eq(cost(q, 'warden_strike'), 17, 'Strike 20 to 17');
      eq(cost(q, 'warden_sweeping_blow'), Math.round(cost(base, 'warden_sweeping_blow') * 0.85), 'Sweeping Blow 15% less');
    },
  },
  {
    name: 'level 45 pick: Mender Bright Word (direct damage +6%) and Slow Flame (damage over time +12%, heals over time +6%)',
    fn() {
      const b = hero('mender', 45, { pick45: 'mender_bright_word' }), base = hero('mender', 45);
      close(dmgMul(b, { ability: 'mender_kindle' }) / dmgMul(base, { ability: 'mender_kindle' }), 1.06, 'Kindle +6%');
      close(dmgMul(b, { ability: 'mender_brand', periodic: true }) / dmgMul(base, { ability: 'mender_brand', periodic: true }), 1, 'a tick: no change');
      const s = hero('mender', 45, { pick45: 'mender_slow_flame' });
      close(dmgMul(s, { ability: 'mender_brand', periodic: true }) / dmgMul(base, { ability: 'mender_brand', periodic: true }), 1.12, 'Brand ticks +12%');
      close(dmgMul(s, { ability: 'mender_kindle' }) / dmgMul(base, { ability: 'mender_kindle' }), 1, 'Kindle: no change');
      close(s.C.stats.mod(s.p, 'healingDone', { periodic: true }).mul / base.C.stats.mod(base.p, 'healingDone', { periodic: true }).mul, 1.06, 'heals over time +6%');
    },
  },
  {
    name: 'level 45 pick: Scribe Steady Desk (spells +6% after 1 s still) and Walking Script (cast while walking, Scrawl and Ink Lash +10%); Wayfinder Planted Aim and Running Shot',
    fn() {
      const base = hero('scribe', 45), sd = hero('scribe', 45, { pick45: 'scribe_steady_desk' });
      const ink = { ability: 'scribe_inkbolt', school: 'ink' };
      close(dmgMul(sd, ink) / dmgMul(base, ink), 1.06, 'standing: +6%');
      sd.p.moving = true;
      close(dmgMul(sd, ink) / dmgMul(base, ink), 1, 'walking: nothing');
      const ws = hero('scribe', 45, { pick45: 'scribe_walking_script' });
      eq(ws.C.stats.mod(ws.p, 'castMove').add, 0.5, 'casts while walking, at half speed');
      close(dmgMul(ws, { ability: 'scribe_scrawl', school: 'ink' }) / dmgMul(base, { ability: 'scribe_scrawl', school: 'ink' }), 1.1, 'Scrawl +10%');
      close(dmgMul(ws, ink) / dmgMul(base, ink), 1, 'Inkbolt: no change');
      const fb = hero('wayfinder', 45), pa = hero('wayfinder', 45, { pick45: 'wayfinder_planted_aim' });
      const shot = { ability: 'wayfinder_quick_shot' };
      close(dmgMul(pa, shot) / dmgMul(fb, shot), 1.06, 'Planted Aim standing: +6%');
      pa.p.moving = true;
      close(dmgMul(pa, shot) / dmgMul(fb, shot), 1, 'Planted Aim walking: nothing');
      const rs = hero('wayfinder', 45, { pick45: 'wayfinder_running_shot' });
      eq(rs.C.stats.mod(rs.p, 'castMove').add, 0.5, 'Aimed Shot on the move');
      close(rs.C.stats.mod(rs.p, 'speed').mul / fb.C.stats.mod(fb.p, 'speed').mul, 1.04, 'moves 4% faster');
      close(dmgMul(rs, shot) / dmgMul(fb, shot), 1, 'no damage on this side');
    },
  },
  {
    name: 'level 45 pick: Inkblade Lone Mark (Nick and Spill +8% on a lone foe) and Ink Spray (Spill splashes 40% onto foes within 3 tiles)',
    fn() {
      const base = hero('inkblade', 45), lm = hero('inkblade', 45, { pick45: 'inkblade_lone_mark' });
      const foe = addMob(lm.world, 'dummy_45', 12, 15);
      const ctx = { ability: 'inkblade_spill', target: foe };
      const bfoe = addMob(base.world, 'dummy_45', 12, 15);
      close(dmgMul(lm, ctx) / dmgMul(base, { ability: 'inkblade_spill', target: bfoe }), 1.08, 'alone: +8%');
      addMob(lm.world, 'dummy_45', 12, 16);
      addMob(base.world, 'dummy_45', 12, 16);
      close(dmgMul(lm, ctx) / dmgMul(base, { ability: 'inkblade_spill', target: bfoe }), 1, 'a second foe beside it: nothing');
      const sp = hero('inkblade', 45, { pick45: 'inkblade_ink_spray' });
      const a = addMob(sp.world, 'dummy_45', 12, 15), b = addMob(sp.world, 'dummy_45', 12, 16), far = addMob(sp.world, 'dummy_45', 20, 15);
      const hb = b.hp, hf = far.hp;
      sp.C.combat.dealDamage(sp.p, a, 200, { ability: 'inkblade_spill', melee: true, noArmor: true });
      assert(b.hp < hb, `the foe beside it takes the splash (${hb} to ${b.hp})`);
      assert(hb - b.hp <= 0.4 * 200 + 1, 'about 40% of the hit, at most');
      eq(far.hp, hf, 'a foe 8 tiles off takes nothing');
      const c = addMob(sp.world, 'dummy_45', 30, 15), d = addMob(sp.world, 'dummy_45', 30, 16), hd = d.hp;
      sp.C.combat.dealDamage(sp.p, c, 200, { ability: 'inkblade_nick', melee: true, noArmor: true });
      eq(d.hp, hd, 'only Spill splashes');
    },
  },
  {
    name: 'level 45 pick (balance): every named build with either side stays over 6 s a plain foe and wins at 45; the Warden with Oathbreaker too',
    fn() {
      for (const cls of CLASSES) for (const b of NAMED_ALL[cls]) for (const o of PICKS_45[cls].options) {
        const r = runBuild({ ...b, picks: { ...b.picks, 45: o } }, 45, 3);
        assert(r.deaths === 0 && r.wins === r.runs && r.ttk >= 6, `${b.id} with ${o}: ${r.ttk.toFixed(1)} s, ${r.deaths} deaths`);
      }
      // Oathbreaker (the bank-and-spend Strike keystone) is in reach of the Forge Reaver and the Spellbreaker at 41 (a third
      // keystone slot from 40): with it and either level 45 side, never under 6 s (BRIEF section 4)
      const OB = 'b2_warden_oathblade_oathbreaker';
      for (const b of NAMED_ALL.warden.filter((x) => x.id !== 'shieldwheel')) for (const o of PICKS_45.warden.options) {
        const path = [...b.path.slice(0, 40), OB, ...b.path.slice(40, 44)];
        const r = runBuild({ ...b, path, picks: { ...b.picks, 45: o } }, 45, 3);
        assert(r.deaths === 0 && r.wins === r.runs && r.ttk >= 6, `${b.id} + Oathbreaker + ${o}: ${r.ttk.toFixed(1)} s`);
      }
    },
  },
  {
    name: 'cap 45: affix tier 11 covers ilvl 41 to 45; every affix has a T11 value, one slow step past T10; drops at ilvl 43 roll T11',
    fn() {
      assert(AFFIX_TIER_TOP.join().startsWith('3,6,9,12,20,23,26,30,35,40,45'), 'tiers 1 to 11 unchanged (12 since cap 50)');
      eq(DROP_RULES.affixTierTop.join(), AFFIX_TIER_TOP.join(), 'the drop rules read the same tops');
      eq(affixTier(40), 10); eq(affixTier(41), 11); eq(affixTier(45), 11);
      for (const [id, a] of Object.entries(AFFIXES)) {
        assert(a.values.length >= 11, `${id}: eleven tiers or more`);
        const [t7, t8, t9, t10, t11] = a.values.slice(6, 11);
        assert(t11[0] >= t10[0] && t11[1] >= t10[1] && t11[0] <= t11[1], `${id}: T11 at or above T10`);
        assert(t11[1] - t10[1] <= Math.max(t10[1] - t9[1], t9[1] - t8[1], t8[1] - t7[1]) + 1e-9, `${id}: a slow step, no bigger than one of the last three`);
      }
      const content = { affixes: AFFIXES, rarity: { magic: { affixes: [2, 2], prefixMax: 1, suffixMax: 1 } }, dropRules: DROP_RULES };
      const rng = createRng(45);
      let n = 0;
      for (let i = 0; i < 40; i++) for (const r of rollAffixes({ content, rng }, 'chest', 43, 'magic')) {
        const [lo, hi] = AFFIXES[r.id].values[10];
        assert(r.value >= lo && r.value <= hi, `${r.id} ${r.value} in T11`);
        n++;
      }
      assert(n > 40, 'affixes rolled');
    },
  },
];
