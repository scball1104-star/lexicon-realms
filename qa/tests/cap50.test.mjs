// Cap 50 (stage 4, the Far Margin; BRIEF_cap50_far_margin.md sections 6.1, 6.2 and 6.4, Scott's 24 h default applied
// 2026-12-01): the XP rows 45 to 49 appended (every earlier entry pinned, so the diff can only append), Renown re-anchored
// at 50 (44,240 a rank, a 600 gold chest, no new power), Standing and its rewards, Lantern Recall once a world day, five
// more build points per named build (src/data/builds2_cap50.js PAST_45), affix tier 12 (ilvl 46 to 50). The fight gate is
// qa/sim/builds2.mjs (every build at every level to 50). Titles: qa/tests/titles50.test.mjs.
import { assert, eq } from './_helpers.mjs';
import { duelWorld, fixtureContent, stepN } from '../sim/_fixtures.mjs';
import { createWorld } from '../../src/sim/index.js';
import { PROGRESSION } from '../../src/data/progression.js';
import { RENOWN, STANDING, RECALL } from '../../src/data/renown.js';
import { renownRank, standingBagSlots } from '../../src/sim/renown.js';
import { BUILDS2 } from '../../src/data/builds2.js';
import { PAST_45 } from '../../src/data/builds2_cap50.js';
import { AFFIXES, AFFIX_TIER_TOP, DROP_RULES, affixTier } from '../../src/data/items.js';
import { MOUNT_ABILITIES, MOUNTS, MOUNT_FLAG } from '../../src/data/mounts.js';
import { rollAffixes } from '../../src/sim/loot.js';
import { createRng } from '../../src/sim/rng.js';
import { renownWaitText } from '../../src/ui/menus.js';
import { runBuild, NAMED_ALL, B2_LEVELS, PAST_FIXTURE_MOBS } from '../sim/builds2.mjs';

const CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];
const minutes = (L) => (L <= 30 ? 20 + (L - 14) : 36 + 0.8 * (L - 30));
const formula = (L) => Math.round((4 * (20 + 4 * L) * minutes(L)) / 10) * 10;
// The table as it shipped at cap 45 (stage 3): every entry stays exactly as it is.
const XP_TO_NEXT_45 = [0, 480, 780, 1020, 1440, 1760, 2110, 2500, 2910, 3360, 3840, 4350, 4900, 5470, 6080, 6720, 7390, 8100, 8830, 9600,
  10400, 11230, 12100, 12990, 13920, 14880, 15870, 16900, 17950, 19040, 20160, 21200, 22260, 23350, 24460, 25600, 26760, 27960, 29170, 30410,
  31680, 32970, 34290, 35640, 37000];
const XP_AT_45 = [0, 0, 480, 1260, 2280, 3720, 5480, 7590, 10090, 13000, 16360, 20200, 24550, 29450, 34920, 41000, 47720, 55110, 63210, 72040, 81640,
  92040, 103270, 115370, 128360, 142280, 157160, 173030, 189930, 207880, 226920, 247080, 268280, 290540, 313890, 338350,
  363950, 390710, 418670, 447840, 478250, 509930, 542900, 577190, 612830, 649830];

/** Record what the Renown and titles modules emit outside a step (grantXp runs between steps). */
function recorder(w) {
  const C = w.internals, out = [], base = C.emit;
  C.emit = (ev) => { out.push(ev); base(ev); };
  return out;
}
/** A cap 50 hero with Standing q (and nothing else of Renown). */
function standingHero(q, { cls = 'warden', content = null, x = 10, y = 15, day = 0 } = {}) {
  const w = createWorld({ seed: 50, content: content || fixtureContent(), day });
  const pid = w.addPlayer({ name: 'Margin', cls, zone: 'arena', x, y, level: 50, gearMode: 'design', renown: { level: q, q } });
  return { w, pid, p: w.get(pid), C: w.internals };
}

export const tests = [
  {
    name: 'cap 50 XP: levels 1 to 44 pinned, rows 45 to 49 only appended (38,400 / 39,820 / 41,270 / 42,740 / 44,240), each on the formula; xpRate rows only (trimmed rows from the balance loop on, last BACKLOG 191)',
    fn() {
      eq(PROGRESSION.maxLevel, 50, 'cap 50');
      eq(PROGRESSION.xpToNext.length, 50, 'indexes 0 to 49 (50 is the cap)');
      for (let L = 0; L < 45; L++) eq(PROGRESSION.xpToNext[L], XP_TO_NEXT_45[L], `xp to next at ${L} unchanged`);
      eq([45, 46, 47, 48, 49].map((L) => PROGRESSION.xpToNext[L]).join(), '38400,39820,41270,42740,44240', 'the appended rows');
      for (let L = 15; L < 50; L++) eq(PROGRESSION.xpToNext[L], formula(L), `formula at ${L}`);
      eq(JSON.stringify(PROGRESSION.xpRate), JSON.stringify([[3, 1.1], [9, 0.83], [19, 0.72], [29, 1], [34, 0.9], [39, 0.7], [44, 0.6], [49, 0.55]]), 'tuning goes in xpRate rows (decision 17): Phase 5 balance loop, BACKLOG 118 (xprate3539) and 119 (xprate4549), then BACKLOG 191 (namexp: kill XP x1.3 with 10 to 19 at 0.65, 30 to 34 at 0.9, 35 to 39 at 0.7, 40 to 44 at 0.6, 45 to 49 at 0.55), BALANCE.md');
    },
  },
  {
    name: 'cap 50 XP: xpAtLevel 0 to 45 pinned, 46 to 50 the running total (856,300 at 50); the stage holds 206,470 XP and 248 target minutes',
    fn() {
      const A = PROGRESSION.xpAtLevel;
      eq(A.length, 51, 'index 0 to 50');
      for (let L = 0; L <= 45; L++) eq(A[L], XP_AT_45[L], `cumulative at ${L} unchanged`);
      let sum = 0;
      for (let L = 1; L <= 50; L++) { eq(A[L], sum, `cumulative at ${L}`); sum += PROGRESSION.xpToNext[L] || 0; }
      eq([46, 47, 48, 49, 50].map((L) => A[L]).join(), '688230,728050,769320,812060,856300');
      eq(A[50] - A[45], 206470, 'the stage holds 206,470 XP');
      eq(Math.round([45, 46, 47, 48, 49].reduce((s, L) => s + minutes(L), 0)), 248, '248 target minutes');
    },
  },
  {
    name: 'cap 50: a hero at 45 (the old cap) levels to 50 one level at a time on character XP; overflow at 50 fills Renown at 44,240 a rank; gold kept',
    fn() {
      const { world: w, pid, p } = duelWorld({ cls: 'scribe', level: 45 });
      p.gold = 450;
      const levels = [];
      let total = 0;
      while (p.level < 50) {
        const before = p.level;
        w.grantXp(pid, 3000);
        total += 3000;
        if (p.level < 50) assert(!p.renown || p.renown.xp === 0, `no Renown fill below the cap (level ${p.level})`);
        if (p.level > before) levels.push(p.level);
      }
      eq(levels.join(), '46,47,48,49,50', 'one level at a time');
      eq(p.xp, 0, 'no XP bar at the cap');
      eq(p.renown.xp, total - 206470, 'the grant that crossed 50 sends its rest to Renown');
      eq(w.internals.renown.xpToNext, 44240, 'the rank in force at 50');
      w.grantXp(pid, 44240 - p.renown.xp - 1);
      eq(p.renown.level, 0, 'one XP short of a rank');
      w.grantXp(pid, 1);
      eq(p.renown.level, 1, 'a Renown rank at 44,240');
      eq(p.gold, 450, 'overflow is not sold for gold');
      const hud = w.internals.hud.build(p);
      eq(hud.xp.renown.need, 44240, 'the bar shows the cap 50 rank');
    },
  },
  {
    name: 'renown at 50: re-anchored by the cap (19,200 and 200 gold below 50, 44,240 and 600 at 50), no new power (+10% stat cap stays), Lantern Glow still once',
    fn() {
      eq(JSON.stringify(PROGRESSION.renown.byCap), JSON.stringify(RENOWN.byCap), 'progression.js and renown.js agree');
      for (const [cap, size, gold] of [[35, 19200, 200], [45, 19200, 200], [49, 19200, 200], [50, 44240, 600]]) {
        const r = renownRank(PROGRESSION.renown, cap);
        eq(r.xpToNext, size, `rank at cap ${cap}`); eq(r.goldChest, gold, `chest at cap ${cap}`);
      }
      eq(PROGRESSION.renown.statCap, 10, 'the +10% lifetime cap stays');
      const { world: w, pid, p } = duelWorld({ cls: 'mender', level: 50 });
      w.grantXp(pid, 44240 * 2);
      const ch = w.internals.renown.offer(p).choices;
      assert(ch.some((c) => c.id === 'gold' && c.gold === 600 && c.label === '600 gold'), 'a 600 gold chest');
      assert(ch.some((c) => c.id === 'glow') && ch.filter((c) => c.kind === 'stat').length === 5, 'glow once and +1% stats while under the cap');
      w.enqueue(pid, { t: 'renown_pick', choice: 'gold' }); w.step();
      eq(p.gold, 600, 'the chest pays 600');
      // a cap 45 world (a copy of the content) keeps the old rank
      const C45 = { ...fixtureContent(), progression: { ...fixtureContent().progression, maxLevel: 45 } };
      const w45 = createWorld({ seed: 4, content: C45 });
      const id45 = w45.addPlayer({ name: 'Old', cls: 'warden', zone: 'arena', x: 10, y: 15, level: 45, gearMode: 'design' });
      w45.grantXp(id45, 19200);
      eq(w45.get(id45).renown.level, 1, 'cap 45: 19,200 a rank');
      eq(w45.get(id45).renown.q | 0, 0, 'no Standing below a cap of 50');
      eq(renownWaitText({}), 'Renown waits until you reach level 50.', 'the waiting note defaults to 50');
    },
  },
  {
    name: 'renown at 50 (saves): a hero saved at 45 with Renown XP gets it back as character XP; a 50 hero keeps partial XP past 19,200; over the rank clamps; no migration',
    fn() {
      const w = createWorld({ seed: 45, content: fixtureContent() });
      const a = w.get(w.addPlayer({ name: 'Fortyfive', cls: 'inkblade', zone: 'arena', x: 10, y: 15, level: 45, xp: 0, renown: { level: 3, xp: 9000, pending: 1, stats: { agi: 2 } } }));
      eq(a.level, 45); eq(a.xp, 9000, 'partial Renown became character XP 1:1'); eq(a.renown.xp, 0);
      eq(a.renown.level, 3, 'ranks kept'); eq(a.renown.stats.agi, 2, 'stats kept'); eq(a.renown.pending, 1, 'pick kept');
      const hud = w.internals.hud.build(a);
      assert(hud.xp.renown.waiting && /reach level 50/.test(renownWaitText(hud.xp.renown)), 'waits for 50');
      const b = w.get(w.addPlayer({ name: 'Fifty', cls: 'warden', zone: 'arena', x: 12, y: 15, level: 50, renown: { level: 4, xp: 30000 } }));
      eq(b.renown.xp, 30000, 'a 50 hero keeps 30,000 (under 44,240)');
      const c = w.get(w.addPlayer({ name: 'Edit', cls: 'warden', zone: 'arena', x: 14, y: 15, level: 50, renown: { level: 1, xp: 99999, q: -4 } }));
      eq(c.renown.xp, 44239, 'clamped to the rank'); eq(c.renown.q, 0, 'Standing clamped');
      const save = w.saveFields(b.id);
      eq(save.renown.xp, 30000); assert(!('q' in save.renown), 'no Standing field until there is Standing');
    },
  },
  {
    name: 'Standing: ranks earned at cap 50 count; the rewards come at 1, 3, 5, 8, 12 and 20 (title, Vellum Grey, Lantern Recall, a bag slot, ink-blue glow, title)',
    fn() {
      eq(STANDING.fromCap, 50);
      eq(STANDING.rewards.map((r) => `${r.rank}:${r.kind}`).join(), '1:title,3:mount,5:recall,8:bag,12:glow,20:title');
      const { world: w, pid, p } = duelWorld({ cls: 'wayfinder', level: 50 });
      const ev = recorder(w);
      w.grantXp(pid, 44240);
      eq(p.renown.q, 1, 'Standing 1');
      const st = ev.find((e) => e.type === 'standing');
      assert(st && st.q === 1 && st.rewards.includes('the title "of the Margin"'), 'standing event names the reward');
      assert(p.titles.includes('of_the_margin'), 'the title "of the Margin"');
      assert(ev.some((e) => e.type === 'title_earned' && e.title === 'of_the_margin'), 'title_earned');
      let hud = w.internals.hud.build(p).xp.renown;
      eq(hud.standing.q, 1); eq(hud.standing.next.rank, 3, 'next at 3');
      assert(!hud.recall, 'no Recall before Standing 5');
      eq(standingBagSlots(p, PROGRESSION.renown), 0);
      w.grantXp(pid, 44240 * 7);
      eq(p.renown.q, 8);
      hud = w.internals.hud.build(p).xp.renown;
      assert(hud.recall && hud.recall.ready, 'Lantern Recall ready at Standing 5 and up');
      eq(standingBagSlots(p, PROGRESSION.renown), 1, 'one more bag slot at 8');
      assert(!p.auras.some((a) => a.id === 'renown_glow'), 'no glow yet');
      w.grantXp(pid, 44240 * 4);
      eq(p.renown.q, 12);
      const g = p.auras.find((a) => a.id === 'renown_glow');
      assert(g && g.def.color === 'ink' && g.def.name === 'Ink-Blue Lantern Glow' && g.def.icon === 'icon_lantern', 'the glow turns ink blue (given without the pick)');
      assert(!w.internals.renown.offer(p).choices.some((c) => c.id === 'glow'), 'no wasted Lantern Glow pick once Standing gave it');
      w.grantXp(pid, 44240 * 8);
      eq(p.renown.q, 20);
      assert(p.titles.includes('named_twice'), 'the title "Named Twice"');
      eq(w.internals.hud.build(p).xp.renown.standing.next, null, 'every reward earned');
      eq(p.renown.level, 20, 'Standing counts the same ranks');
      eq(ev.filter((e) => e.type === 'title_earned' && e.title === 'of_the_margin').length, 1, 'a title is earned once');
    },
  },
  {
    name: 'Standing (saves): q and the recall day round-trip; rewards re-apply on load without new events; glow stays ink; titles saved with it',
    fn() {
      const { w, pid, p } = standingHero(12);
      assert(p.titles.includes('of_the_margin'), 'Standing 1 title from the save');
      eq(p.auras.find((a) => a.id === 'renown_glow').def.color, 'ink');
      p.renown.rd = 7;
      const save = w.saveFields(pid);
      eq(save.renown.q, 12); eq(save.renown.rd, 7); eq(save.titles.join(), 'of_the_margin,of_the_quiet_month');
      const w2 = createWorld({ seed: 2, content: fixtureContent() });
      const ev = recorder(w2);
      const p2 = w2.get(w2.addPlayer({ name: 'Back', cls: 'warden', zone: 'arena', x: 10, y: 15, level: 50, ...JSON.parse(JSON.stringify(save)) }));
      eq(p2.renown.q, 12); eq(p2.renown.rd, 7);
      eq(ev.filter((e) => e.type === 'title_earned').length, 0, 'nothing earned twice on load');
      eq(p2.auras.filter((a) => a.id === 'renown_glow').length, 1, 'one glow');
    },
  },
  {
    name: 'Standing 3: the Vellum Grey is taught when its mount is in the content (lane s4mount), owed until then, and never twice',
    fn() {
      const vg = { ...MOUNTS.lampfall_elk, id: 'vellum_grey', name: 'Vellum Grey', item: 'mount_vellum_grey', ability: 'mount_vellum_grey', price: 0 };
      const ab = { ...MOUNT_ABILITIES.mount_lampfall_elk, id: 'mount_vellum_grey', name: 'Summon Vellum Grey', mount: 'vellum_grey' };
      const base = fixtureContent();
      const withVg = { ...base, abilities: { ...base.abilities, mount_vellum_grey: ab },
        mounts: { kinds: { vellum_grey: vg }, order: ['vellum_grey'], byItem: {}, byAbility: { mount_vellum_grey: 'vellum_grey' }, flag: MOUNT_FLAG, pace: 'best' } };
      const none = standingHero(3);
      assert(!none.p.known.includes('mount_vellum_grey'), 'no mount in this content: owed');
      const save = none.w.saveFields(none.pid);
      const w = createWorld({ seed: 3, content: withVg });
      const p = w.get(w.addPlayer({ name: 'Later', cls: 'warden', zone: 'arena', x: 10, y: 15, level: 50, ...save }));
      assert(p.known.includes('mount_vellum_grey'), 'the owed mount is taught on load once it exists');
      const n = p.known.filter((k) => k === 'mount_vellum_grey').length;
      w.grantXp(p.id, 44240 * 2);
      eq(p.known.filter((k) => k === 'mount_vellum_grey').length, n, 'never twice');
      const lo = standingHero(2, { content: withVg });
      assert(!lo.p.known.includes('mount_vellum_grey'), 'not before Standing 3');
      lo.w.grantXp(lo.pid, 44240);
      assert(lo.p.known.includes('mount_vellum_grey'), 'taught at Standing 3');
    },
  },
  {
    name: 'Lantern Recall: a 10 s cast to your last lantern, Standing 5, once a world day (state.day, not the PC clock); outdoors only',
    fn() {
      eq(RECALL.castSec, 10);
      const { w, pid, p } = standingHero(5);
      p.lantern = { zone: 'arena', id: 'arena_far', x: 50, y: 25 };
      const tiles = () => [Math.floor(p.x / 256), Math.floor((p.y - 1) / 256)];
      w.enqueue(pid, { t: 'renown_pick', recall: true });
      const e0 = w.step();
      assert(e0.some((e) => e.type === 'recall_start' && e.id === pid), 'the cast starts');
      assert(!w.internals.hud.build(p).xp.renown.recall.ready, 'not ready while casting');
      stepN(w, 195);
      eq(tiles().join(), '10,15', 'still casting at 9.8 s');
      const done = stepN(w, 10);
      const ev = done.find((e) => e.type === 'recall');
      assert(ev && ev.lantern === 'arena_far', 'arrives at the lantern');
      assert(Math.abs(tiles()[0] - 50) <= 1 && Math.abs(tiles()[1] - 25) <= 1, `beside the lantern (${tiles()})`);
      eq(p.renown.rd, 0, 'used on day 0');
      w.enqueue(pid, { t: 'renown_pick', recall: true });
      assert(w.step().some((e) => e.type === 'recall_fail' && e.reason === 'used'), 'once a day');
      assert(w.internals.hud.build(p).xp.renown.recall.used, 'the panel says used today');
      w.setDay(1);
      w.enqueue(pid, { t: 'renown_pick', recall: true });
      assert(w.step().some((e) => e.type === 'recall_start'), 'a new world day: again');
      eq(w.saveFields(pid).renown.rd, 0, 'the save keeps the day it was last used');
    },
  },
  {
    name: 'Lantern Recall: locked under Standing 5; moving, a fight or death breaks the cast; refused indoors and to an indoor lantern',
    fn() {
      const lo = standingHero(4);
      lo.w.enqueue(lo.pid, { t: 'renown_pick', recall: true });
      assert(lo.w.step().some((e) => e.type === 'recall_fail' && e.reason === 'locked'), 'locked at Standing 4');
      const { w, pid, p } = standingHero(5);
      p.lantern = { zone: 'arena', id: 'arena_far', x: 50, y: 25 };
      w.enqueue(pid, { t: 'renown_pick', recall: true }); w.step();
      stepN(w, 20);
      w.enqueue(pid, { t: 'move', dx: 1, dy: 0 });
      const mv = stepN(w, 3);
      assert(mv.some((e) => e.type === 'recall_stop' && e.reason === 'move'), 'moving breaks it');
      assert(p.renown.rd == null, 'a broken cast is not the day\'s recall');
      w.enqueue(pid, { t: 'stop' }); stepN(w, 3);
      w.enqueue(pid, { t: 'renown_pick', recall: true }); w.step();
      p.inCombat = true;
      assert(stepN(w, 2).some((e) => e.type === 'recall_stop' && e.reason === 'combat'), 'a fight breaks it');
      p.inCombat = false;
      w.enqueue(pid, { t: 'renown_pick', recall: true });
      assert(w.step().some((e) => e.type === 'recall_start'), 'starts again');
      p.hp = 0; p.dead = true;
      assert(stepN(w, 2).some((e) => e.type === 'recall_stop' && e.reason === 'dead'), 'death breaks it');
      // indoors: the fixture arena as an interior
      const base = fixtureContent();
      const indoor = { ...base, zones: { arena: { ...base.zones.arena, kind: 'interior' } } };
      const d = standingHero(5, { content: indoor });
      d.w.enqueue(d.pid, { t: 'renown_pick', recall: true });
      assert(d.w.step().some((e) => e.type === 'recall_fail' && e.reason === 'indoors'), 'refused indoors');
      const o = standingHero(5);
      o.p.lantern = { zone: 'nowhere', id: 'x', x: 1, y: 1 };
      o.w.enqueue(o.pid, { t: 'renown_pick', recall: true });
      assert(o.w.step().some((e) => e.type === 'recall_fail' && e.reason === 'no_lantern'), 'no lantern to go to');
    },
  },
  {
    name: 'cap 50: every named build spends 50 points (five more for 46 to 50 on its own tracks), all legal at 46, 48 and 50; keystones within the slots',
    fn() {
      for (const cls of CLASSES) for (const b of BUILDS2[cls].builds) {
        eq(b.path.length, 50, `${b.id} 50 points`);
        eq(PAST_45[b.id].length, 5, `${b.id}: five cap 50 points`);
        eq(b.path.slice(45).join(), PAST_45[b.id].join(), `${b.id}: appended after its 45`);
        for (const id of PAST_45[b.id]) assert(b.tracks.some((t) => id.startsWith(`b2_${cls}_${t}_`)) && BUILDS2[cls].nodes[id], `${b.id}: ${id} on its own tracks`);
        for (const L of [46, 48, 50]) {
          const { p, C } = duelWorld({ cls, level: L, learnAll: false, builds2: true });
          for (const id of b.path.slice(0, L)) assert(C.b2.learn(p, { node: id }), `${b.id} L${L}: ${id} (${C.b2.whyNot(p, id)})`);
          eq(C.b2.points(p).free, 0, `${b.id}: no point left at ${L}`);
          assert(C.b2.points(p).keystones <= C.b2.points(p).keystoneSlots, `${b.id}: keystones within the slots at ${L}`);
        }
        assert(!PAST_45[b.id].includes('b2_warden_oathblade_oathbreaker'), `${b.id}: not Oathbreaker`);
      }
    },
  },
  {
    name: 'cap 50 gate (sample): the gate runs to 50 on synthetic foes past the fixtures; one build a class wins at 50 near the band (2 runs: 8 to 15 s; the gate holds 9 to 14 at 20)',
    fn() {
      eq(B2_LEVELS.length, 50, 'the gate covers 1 to 50');
      eq(B2_LEVELS[49], 50);
      for (const L of [46, 50]) assert(PAST_FIXTURE_MOBS[`brute_${L}`] && PAST_FIXTURE_MOBS[`brute_${L}`].level === L, `a level ${L} brute`);
      for (const cls of CLASSES) {
        const b = NAMED_ALL[cls][0];
        const r = runBuild(b, 50, 2);
        assert(r.deaths === 0 && r.wins === r.runs && r.ttk >= 8 && r.ttk <= 15, `${b.id} at 50: ${r.ttk.toFixed(1)} s, ${r.deaths} deaths`);
      }
    },
  },
  {
    name: 'cap 50: affix tier 12 covers ilvl 46 to 50; every affix has a T12 value, one slow step past T11; drops at ilvl 48 roll T12',
    fn() {
      eq(AFFIX_TIER_TOP.join(), '3,6,9,12,20,23,26,30,35,40,45,50');
      eq(DROP_RULES.affixTierTop.join(), AFFIX_TIER_TOP.join(), 'the drop rules read the same tops');
      eq(affixTier(45), 11); eq(affixTier(46), 12); eq(affixTier(50), 12);
      for (const [id, a] of Object.entries(AFFIXES)) {
        eq(a.values.length, 12, `${id}: twelve tiers`);
        const [t8, t9, t10, t11, t12] = a.values.slice(7, 12);
        assert(t12[0] >= t11[0] && t12[1] >= t11[1] && t12[0] <= t12[1], `${id}: T12 at or above T11`);
        assert(t12[1] - t11[1] <= Math.max(t11[1] - t10[1], t10[1] - t9[1], t9[1] - t8[1]) + 1e-9, `${id}: a slow step, no bigger than one of the last three`);
      }
      const content = { affixes: AFFIXES, rarity: { magic: { affixes: [2, 2], prefixMax: 1, suffixMax: 1 } }, dropRules: DROP_RULES };
      const rng = createRng(50);
      let n = 0;
      for (let i = 0; i < 40; i++) for (const r of rollAffixes({ content, rng }, 'chest', 48, 'magic')) {
        const [lo, hi] = AFFIXES[r.id].values[11];
        assert(r.value >= lo && r.value <= hi, `${r.id} ${r.value} in T12`);
        n++;
      }
      assert(n > 40, 'affixes rolled');
    },
  },
];
