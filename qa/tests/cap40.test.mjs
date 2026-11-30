// Cap 40 (stage 2, Keepers' Terrace and the Sealed Stacks; BRIEF_cap40_terrace_stacks.md sections 5 to 8, Scott approved
// 2026-11-28): the XP curve to 40, a hero levelling 35 to 40 and then filling Renown again, the third keystone slot at 40
// (sim, talents window pips on desktop and phones, the level-up line), five more build points per named build, affix tier
// 10 (ilvl 36 to 40), BUILDS_2 6.8 drop pacing from 35 up, rifts to 40, and the Inkblade's band step at 36. The fight gate
// is qa/sim/builds2.mjs (every build at every level to 40). Renown's convert and resume: qa/tests/renown.test.mjs.
import { assert, eq } from './_helpers.mjs';
import { duelWorld } from '../sim/_fixtures.mjs';
import { PROGRESSION } from '../../src/data/progression.js';
import { RENOWN } from '../../src/data/renown.js';
import { BUILDS2, RULES } from '../../src/data/builds2.js';
import { PAST_35 } from '../../src/data/builds2_cap40.js';
import { AFFIXES, AFFIX_TIER_TOP, DROP_RULES, affixTier } from '../../src/data/items.js';
import { RIFT_RULES, parseRiftId } from '../../src/data/rift.js';
import { rollAffixes, bandRule } from '../../src/sim/loot.js';
import { createRng } from '../../src/sim/rng.js';
import { hitPx } from '../../src/ui/layout.js';
import { talents2Rect, talents2Layout, keystonePips, keystoneSlots as uiKeystoneSlots } from '../../src/ui/talents2.js';
import { xpToNext as uiXpToNext, MAX_LEVEL as UI_MAX } from '../../src/ui/gamedata.js';
import { makeHero } from '../sim/builds2.mjs';

const CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];
// BRIEF section 5: 4 x kill XP x target minutes, rounded to tens; minutes 20 + (L - 14) to 30, then 36 + 0.8 x (L - 30)
const minutes = (L) => (L <= 30 ? 20 + (L - 14) : 36 + 0.8 * (L - 30));
const formula = (L) => Math.round((4 * (20 + 4 * L) * minutes(L)) / 10) * 10;

export const tests = [
  {
    name: 'cap 40: maxLevel 40 or past it; XP to next for 35 to 39 is 25,600 / 26,760 / 27,960 / 29,170 / 30,410 and matches the formula; 1 to 34 unchanged',
    fn() {
      assert(PROGRESSION.maxLevel >= 40, 'cap 40 or past it (45 since cap 45 stage 3, qa/tests/cap45.test.mjs)');
      eq([35, 36, 37, 38, 39].map((L) => PROGRESSION.xpToNext[L]).join(), '25600,26760,27960,29170,30410');
      for (let L = 15; L < 40; L++) eq(PROGRESSION.xpToNext[L], formula(L), `xp to next at ${L}`);
      eq([30, 31, 32, 33, 34].map((L) => PROGRESSION.xpToNext[L]).join(), '20160,21200,22260,23350,24460', '30 to 34 unchanged');
      eq(PROGRESSION.xpToNext.length, PROGRESSION.maxLevel, 'no entry past the cap (39 at cap 40, 44 at cap 45)');
      eq(PROGRESSION.renown.xpToNext, 19200, 'Renown rank size stays 19,200 (decision 3)');
      eq(RENOWN.xpToNext, 19200);
      eq(UI_MAX, PROGRESSION.maxLevel, 'the UI fallback table knows the cap');
      for (let L = 1; L <= UI_MAX; L++) eq(uiXpToNext(L), L >= UI_MAX ? 0 : PROGRESSION.xpToNext[L], `ui xp to next at ${L}`);
    },
  },
  {
    name: 'cap 40: xpAtLevel is the running total, 338,350 at 35 and 478,250 at 40; the stage holds 139,900 XP',
    fn() {
      const A = PROGRESSION.xpAtLevel;
      eq(A.length, PROGRESSION.maxLevel + 1, 'index 0 to the cap');
      let sum = 0;
      for (let L = 1; L <= 40; L++) { eq(A[L], sum, `cumulative at ${L}`); sum += PROGRESSION.xpToNext[L] || 0; }
      eq(A[35], 338350, '35 unchanged'); eq(A[30], 226920, '30 unchanged');
      eq([36, 37, 38, 39, 40].map((L) => A[L]).join(), '363950,390710,418670,447840,478250');
      eq(A[40] - A[35], 139900, 'the stage holds 139,900 XP');
      eq(Math.round(minutes(35) + minutes(36) + minutes(37) + minutes(38) + minutes(39)), 208, '208 target minutes');
    },
  },
  {
    name: 'cap 40: a hero at 35 (the old cap) levels 35 to 40 one level at a time on character XP (to the cap 45 since stage 3: qa/tests/cap45.test.mjs and renown.test.mjs cover the overflow); gold kept',
    fn() {
      const { world: w, pid, p } = duelWorld({ cls: 'scribe', level: 35 });
      p.gold = 321;
      const levels = [];
      let total = 0;
      while (p.level < 40) {
        const before = p.level;
        w.grantXp(pid, 1500);
        total += 1500;
        if (p.level < 40) assert(!p.renown || p.renown.xp === 0, `no Renown fill below the cap (level ${p.level})`);
        if (p.level > before) levels.push([p.level, total]);
      }
      eq(levels.map(([L]) => L).join(), '36,37,38,39,40', 'one level at a time');
      for (const [L, t] of levels) assert(t >= PROGRESSION.xpAtLevel[L] - PROGRESSION.xpAtLevel[35] && t - 1500 < PROGRESSION.xpAtLevel[L] - PROGRESSION.xpAtLevel[35], `reached ${L} at its cumulative XP`);
      eq(p.xp, total - 139900, 'past 40 the rest is character XP toward 41 (cap 45)');
      assert(!p.renown || p.renown.xp === 0, 'nothing to Renown at 40 now');
      eq(p.gold, 321, 'gold kept');
    },
  },
  {
    name: 'cap 40: the third keystone slot opens at 40 (not 39), in the sim and in the talents window rule mirror',
    fn() {
      eq(JSON.stringify(RULES.keystoneSlots), JSON.stringify([[10, 1], [25, 2], [40, 3]]), 'the rule was already data');
      for (const [L, n] of [[9, 0], [10, 1], [24, 1], [25, 2], [39, 2], [40, 3]]) eq(uiKeystoneSlots(L), n, `window: ${n} at ${L}`);
      const { p, C } = duelWorld({ cls: 'warden', level: 39, learnAll: false, builds2: true });
      eq(C.b2.points(p).keystoneSlots, 2, 'sim: 2 at 39');
      const { p: q, C: C2 } = duelWorld({ cls: 'warden', level: 40, learnAll: false, builds2: true });
      eq(C2.b2.points(q).keystoneSlots, 3, 'sim: 3 at 40');
      // a third keystone is refused at 39 and taken at 40 (the Grapple Skirmisher's path: Kick and Shoot is her 40th point)
      const gs = { ...BUILDS2.wayfinder.builds.find((b) => b.id === 'grapple_skirmisher'), cls: 'wayfinder' };
      const lo = makeHero({ ...gs, path: gs.path.slice(0, 39) }, 39);
      eq(lo.C.b2.points(lo.p).keystones, 2, 'two keystones at 39');
      eq(lo.C.b2.whyNot(lo.p, 'b2_wayfinder_close_kick_and_shoot'), 'points', 'no point left at 39');
      const hi = makeHero(gs, 40);
      eq(hi.C.b2.points(hi.p).keystones, 3, 'three keystones at 40');
      const hold = makeHero({ ...gs, path: [...gs.path.slice(0, 39)] }, 40);
      eq(hold.C.b2.whyNot(hold.p, 'b2_wayfinder_close_kick_and_shoot'), '', 'the 40th point may be the third keystone');
      // a hero at 39 holding two cannot take a third even with a free point
      const two = makeHero({ ...gs, path: gs.path.slice(0, 38) }, 39);
      eq(two.C.b2.points(two.p).free, 1, 'one point free at 39');
      eq(two.C.b2.whyNot(two.p, 'b2_wayfinder_close_kick_and_shoot'), 'keystones', 'slots full at 39');
    },
  },
  {
    name: 'cap 40: every named build spends 40 points by 40 (five more for 36 to 40 on its own tracks), all legal, keystones within the slots at every level',
    fn() {
      let thirds = 0;
      for (const cls of CLASSES) for (const b of BUILDS2[cls].builds) {
        assert(b.path.length >= 40, `${b.id} 40 points (45 since cap 45)`);
        eq(PAST_35[b.id].length, 5, `${b.id}: five cap 40 points`);
        for (const id of PAST_35[b.id]) assert(b.tracks.some((t) => id.startsWith(`b2_${cls}_${t}_`)), `${b.id}: ${id} on its own tracks`);
        const { p, C } = duelWorld({ cls, level: 40, learnAll: false, builds2: true });
        for (const id of b.path.slice(0, 40)) assert(C.b2.learn(p, { node: id }), `${b.id}: ${id} (${C.b2.whyNot(p, id)})`);
        eq(C.b2.points(p).free, 0, `${b.id}: no point left at 40`);
        // keystones held at each level never pass that level's slots (the path is spent one point a level)
        let keys = 0;
        b.path.slice(0, 40).forEach((id, i) => { if (BUILDS2[cls].nodes[id].keystone && !b.path.slice(0, i).includes(id)) keys++; assert(keys <= uiKeystoneSlots(i + 1), `${b.id}: ${keys} keystones at ${i + 1}`); });
        if (keys === 3) { thirds++; assert(BUILDS2[cls].nodes[b.path[39]].keystone, `${b.id}: the third keystone is the 40th point`); }
      }
      assert(thirds >= 1, 'at least one named build holds three keystones at 40');
    },
  },
  {
    name: 'cap 40 (talents window): the keystone pips sit on the header, inside the window, clear of every button, on desktop and every phone layer',
    fn() {
      const LAYERS = [
        { touch: false, W: 640, H: 360, css: 1 }, { touch: true, W: 844, H: 390, css: 1 }, { touch: true, W: 932, H: 430, css: 1 }, { touch: true, W: 780, H: 360, css: 1 },
        { touch: true, W: 667, H: 375, css: 1 }, { touch: true, W: 640, H: 360, css: 1 }, { touch: true, W: 844, H: 390, css: 1.5 },
      ];
      const spentW = 90;   // "Spent 40 of 40" is about 70 px in the game font; measured wide on purpose
      for (const ly of LAYERS) for (const cls of CLASSES) {
        const L = { touch: ly.touch, W: ly.W, H: ly.H, minHit: ly.touch ? hitPx(ly.css) : 15 };
        const R = talents2Rect(L);
        const lay = talents2Layout(R, cls, { touch: L.touch, hit: L.minHit, tab: 'strength', level: 40 });
        const kp = keystonePips(lay, R, spentW, { touch: L.touch });
        assert(kp, `${ly.W}x${ly.H}${ly.touch ? ' phone' : ''} ${cls}: the pips fit`);
        eq(kp.n, 3, 'three pips');
        assert(kp.x >= R.x && kp.y >= R.y && kp.x + kp.w <= R.x + R.w && kp.y + kp.h <= R.y + lay.headH, `${ly.W}x${ly.H}: inside the header`);
        assert(kp.x + kp.w + 8 <= lay.pointsRight - spentW, 'left of the Spent line');
        for (const [id, b] of Object.entries(lay.buttons)) if (b && id !== 'leaning') {
          const hitV = kp.x < b.x + b.w && b.x < kp.x + kp.w && kp.y < b.y + b.h && b.y < kp.y + kp.h;
          assert(!hitV, `${ly.W}x${ly.H} ${cls}: pips clear of ${id}`);
        }
      }
    },
  },
  {
    name: 'cap 40: affix tier 10 covers ilvl 36 to 40; every affix has a T10 value, one slow step past T9; drops at ilvl 38 roll T10 (T11 since cap 45)',
    fn() {
      eq(AFFIX_TIER_TOP.slice(0, 10).join(), '3,6,9,12,20,23,26,30,35,40');
      eq(DROP_RULES.affixTierTop.join(), AFFIX_TIER_TOP.join(), 'the drop rules read the same tops');
      eq(affixTier(35), 9); eq(affixTier(36), 10); eq(affixTier(40), 10);
      for (const [id, a] of Object.entries(AFFIXES)) {
        assert(a.values.length >= 10, `${id}: ten tiers (eleven since cap 45)`);
        const [t6, t7, t8, t9, t10] = a.values.slice(5, 10);
        assert(t10[0] >= t9[0] && t10[1] >= t9[1] && t10[0] <= t10[1], `${id}: T10 at or above T9`);
        const step = t10[1] - t9[1];
        assert(step <= Math.max(t9[1] - t8[1], t8[1] - t7[1], t7[1] - t6[1]) + 1e-9, `${id}: a slow step, no bigger than one of the last three`);
      }
      const content = { affixes: AFFIXES, rarity: { magic: { affixes: [2, 2], prefixMax: 1, suffixMax: 1 } }, dropRules: DROP_RULES };
      const rng = createRng(40);
      let n = 0;
      for (let i = 0; i < 40; i++) for (const r of rollAffixes({ content, rng }, 'chest', 38, 'magic')) {
        const [lo, hi] = AFFIXES[r.id].values[9];
        assert(r.value >= lo && r.value <= hi, `${r.id} ${r.value} in T10`);
        n++;
      }
      assert(n > 40, 'affixes rolled');
    },
  },
  {
    name: 'cap 40: BUILDS_2 6.8 drop pacing from 35 up: a normal kill at 35 to 40 is 8% gear, 30 / 45 / 25 (rare 23 + epic 2); 34 is the 20 to 34 band',
    fn() {
      for (let L = 35; L <= 40; L++) {
        const r = bandRule(DROP_RULES, 'normal', L);
        eq(r.gearChance, 0.08, `gear chance at ${L}`);
        eq(`${r.weights.common}/${r.weights.magic}/${r.weights.rare + (r.weights.epic || 0)}`, '30/45/25', `weights at ${L}`);
        assert(bandRule(DROP_RULES, 'elite', L).weights.epic > bandRule(DROP_RULES, 'elite', 34).weights.epic, `elites at ${L} roll epics more often than at 34`);
      }
      eq(bandRule(DROP_RULES, 'normal', 34).weights.common, 40, '34 stays in the 20 to 34 band');
    },
  },
  {
    name: 'cap 40: rifts follow the cap (a rift at 40; 41 and up only once the cap passes 40, cap 45 stage 3)',
    fn() {
      assert(RIFT_RULES.maxLevel >= 40, 'rifts reach 40 or past it');
      eq(parseRiftId('rift_ember_40').level, 40);
      eq(parseRiftId(`rift_ember_${RIFT_RULES.maxLevel + 1}`), null, 'none past the rift cap');
    },
  },
  {
    name: 'cap 40 (Inkblade band step): her early -8% damage cut is lifted from level 36, not before',
    fn() {
      const mods = BUILDS2.inkblade.baseline.mods.filter((m) => m.stat === 'damageDone');
      eq(mods.length, 2, 'the cut and the lift');
      const lift = mods.find((m) => m.when && m.when.levelAtLeast);
      eq(lift.when.levelAtLeast, 36);
      assert(Math.abs(0.92 * lift.mul - 1) < 1e-9, 'the lift cancels the cut exactly');
      const at = (L) => { const { p, C } = duelWorld({ cls: 'inkblade', level: L, learnAll: false, builds2: true }); return C.stats.mod(p, 'damageDone').mul; };
      assert(Math.abs(at(35) - 0.92) < 1e-9, `35: 0.92 (got ${at(35)})`);
      assert(Math.abs(at(36) - 1) < 1e-9, `36: 1 (got ${at(36)})`);
      assert(Math.abs(at(40) - 1) < 1e-9, '40: 1');
    },
  },
];
