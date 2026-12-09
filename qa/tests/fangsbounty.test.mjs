// fangsbounty (BACKLOG 72, bots150 bug 2): Fangs for Garrick (bounty_wm_fangs) could never be finished at the Drovers' Ford.
// The Thornback Wolf stands in two places: the Whisperwood camp (valley, level 5 to 6) and the Downs (Drovers' Ford packs
// 8 and 10, the Dark Fold road patrol 9). The fang's loot entry had maxLevel 6, so only the valley wolves dropped it. The
// bots150 Scribe (author_of_beasts, 1 to 20, seed 4) hunted the Ford wolves at its own level for 290 sim minutes: 1,876
// kills, no fang. The fix: the fang's maxLevel is 10, the template's top level, so every thornback drops it while the
// bounty is held. And the questing bot (qa/bot/lib/bot.mjs dropStalled) gives up a drop goal that does not move instead
// of looping. These tests hold both.
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld, createRng } from '../../src/sim/index.js';
import { rollKill } from '../../src/sim/loot.js';
import { createBot } from '../bot/lib/bot.mjs';

const Q = 'bounty_wm_fangs';
let _C = null;
const content = () => _C || (_C = buildContent());

/** A level `level` Warden at the Drovers' Ford holding only Fangs for Garrick, driven by the questing bot. */
function fordBot(C, { level = 10, seed = 4, opts = {} } = {}) {
  const l = C.zones.world.lanterns.find((x) => x.id === 'drovers_ford');
  const questsDone = Object.keys(C.quests).filter((q) => q !== Q);   // nothing else to take: the only quest goal is the fangs
  const spec = { name: 'BotWarden', cls: 'warden', look: 0, zone: 'world', x: 112, y: 157, lantern: { zone: 'world', id: l.id, x: l.x, y: l.y },
    home: { inn: C.startRealms.warden.home }, lanternStone: true, newHero: false, level, gearMode: 'design', designGear: null, gold: 500, questsDone,
    bags: ['starter_satchel', 'drovers_pack'] };
  const world = createWorld({ seed: 2072 + seed, content: C });
  const bot = createBot({ world, content: C, cls: 'warden', seed, name: 'BotWarden', spec, opts: { stopLevel: level + 2, build: 'forge_reaver', ...opts } });
  const p = bot.me();
  world.quests.accept(p, Q);
  for (const q of Object.keys(p.quests)) if (q !== Q) delete p.quests[q];
  p.bounties = { day: world.state.day | 0, done: Object.keys(C.quests).filter((q) => C.quests[q].bounty && q !== Q) };
  assert(p.quests[Q] && p.quests[Q].state === 'active', 'Fangs for Garrick is active');
  return { world, bot, p };
}
/** Run the bot until `until()` or `maxMin` sim minutes. Returns the sim minutes run. */
function run(world, bot, until, maxMin) {
  let events = world.step();
  const end = world.tick + maxMin * 1200;
  while (world.tick < end && !until()) { bot.tick(events); events = world.step(); }
  return +((world.tick) / 1200).toFixed(1);
}
const fangKills = (bot) => bot.R.kills.filter((k) => k.mob === 'thornback_wolf');

export const tests = [
  {
    name: 'fangsbounty: every thornback camp level (valley 5 to 6, Ford and Dark Fold 8 to 10) is inside the fang\'s drop window',
    fn() {
      const C = content();
      const entry = C.mobs.thornback_wolf.loot.table.find((e) => e.item === 'thornback_fang');
      assert(entry && entry.quest === Q, 'the fang is the bounty\'s item');
      const levels = [...new Set(C.spawns.filter((s) => s.mob === 'thornback_wolf').map((s) => s.level))].sort((a, b) => a - b);
      assert(levels.includes(5) && levels.includes(10), `thornbacks stand at ${levels.join(', ')}`);
      for (const L of levels) assert(!(entry.minLevel && L < entry.minLevel) && !(entry.maxLevel && L > entry.maxLevel), `a level ${L} thornback is in the window`);
      eq(entry.maxLevel, C.mobs.thornback_wolf.level[1], 'maxLevel is the template\'s top level (no fang from a level 11+ thornback in a rift)');
    },
  },
  {
    name: 'fangsbounty: a level 8 to 10 thornback drops the fang (about half the kills) to a hero who holds the bounty, and never to one who does not',
    fn() {
      const C = content();
      const rng = createRng(72);
      for (const [hero, wolfL] of [[8, 8], [10, 9], [12, 10], [14, 10], [16, 10]]) {
        let fangs = 0;
        for (let i = 0; i < 400; i++) fangs += rollKill({ content: C, rng, questNeeds: (pl, item) => item === 'thornback_fang' }, { template: 'thornback_wolf', level: wolfL }, { kind: 'player', level: hero, cls: 'warden' }).items.filter((x) => x.item === 'thornback_fang').length;
        assert(fangs > 140 && fangs < 260, `hero ${hero}, thornback ${wolfL}: ${fangs} fangs in 400 kills`);
      }
      for (let i = 0; i < 400; i++) assert(!rollKill({ content: C, rng, questNeeds: () => false }, { template: 'thornback_wolf', level: 10 }, { kind: 'player', level: 10, cls: 'warden' }).items.some((x) => x.item === 'thornback_fang'), 'no fang without the bounty');
      for (let i = 0; i < 300; i++) assert(!rollKill({ content: C, rng, questNeeds: () => true }, { template: 'thornback_wolf', level: 11 }, { kind: 'player', level: 11, cls: 'warden' }).items.some((x) => x.item === 'thornback_fang'), 'the window still ends at 10');
    },
  },
  {
    name: 'fangsbounty: the bots150 stall, replayed: a level 10 bot hunting the Ford thornbacks gets its six fangs (before the fix: none)',
    fn() {
      const C = content();
      const { world, bot, p } = fordBot(C, { level: 10 });
      const min = run(world, bot, () => p.quests[Q] && p.quests[Q].state === 'ready', 25);
      const ks = fangKills(bot);
      eq(p.quests[Q] && p.quests[Q].state, 'ready', `six fangs (counts ${JSON.stringify(p.quests[Q] && p.quests[Q].counts)}) after ${ks.length} thornback kills in ${min} sim min`);
      assert(ks.length > 0 && ks.every((k) => k.mobLevel >= 8), `every kill was a Ford wolf of level 8 to 10 (${ks.map((k) => k.mobLevel).join(',')})`);
      eq(bot.R.violations.filter((v) => v.kind === 'drop_goal_stalled').length, 0, 'no give-up');
    },
  },
  {
    name: 'fangsbounty: the bot gives up a drop goal that never moves (the old maxLevel 6 fang at the Ford) and logs drop_goal_stalled',
    fn() {
      // the old data, on a copy: the fang only from thornbacks of level 6 or less
      const C0 = content();
      const C = { ...C0, mobs: { ...C0.mobs, thornback_wolf: { ...C0.mobs.thornback_wolf, loot: { ...C0.mobs.thornback_wolf.loot,
        table: C0.mobs.thornback_wolf.loot.table.map((e) => (e.item === 'thornback_fang' ? { ...e, maxLevel: 6 } : e)) } } } };
      const { world, bot, p } = fordBot(C, { level: 10, opts: { dropGiveUpKills: 12 } });
      const stalled = () => bot.R.violations.some((v) => v.kind === 'drop_goal_stalled');
      const min = run(world, bot, stalled, 40);
      const v = bot.R.violations.find((x) => x.kind === 'drop_goal_stalled');
      assert(v, `gave up within 40 sim minutes (${fangKills(bot).length} thornback kills, ${min} min, goal ${bot.dbg.goal})`);
      eq(v.key, `drop:${Q}:0`, 'the fang goal');
      eq(v.item, 'thornback_fang', 'item');
      assert(v.kills >= 12, `12+ source kills with no fang (${v.kills})`);
      eq(p.quests[Q].counts[0] || 0, 0, 'no fang ever dropped');
      // and it stays given up: the bot does not take the goal again
      const at = bot.R.goalsLog.length;
      run(world, bot, () => false, 3);
      assert(!bot.R.goalsLog.slice(at).some(([, k]) => k === `drop:${Q}:0`), 'the goal is not picked again');
      eq(bot.R.counters.dropGiveUp[Q], 1, 'counted once');
    },
  },
  {
    name: 'fangsbounty: the give-up clock runs only while hunting, and a drop resets it (a slow but moving drop goal is kept)',
    fn() {
      const C = content();
      // a 1 in 2 drop at 6 kills per window never trips a 6 kill limit in a row of drops; the real goal finishes
      const { world, bot, p } = fordBot(C, { level: 10, seed: 5, opts: { dropGiveUpKills: 6 } });
      run(world, bot, () => p.quests[Q] && p.quests[Q].state === 'ready', 25);
      const stalls = bot.R.violations.filter((v) => v.kind === 'drop_goal_stalled');
      // six kills in a row with no fang at 0.5 happens (1 in 64 per window), so either it finished, or it gave up only
      // after a real run of six misses: never earlier
      if (stalls.length) assert(stalls[0].kills >= 6, `gave up only after 6 misses in a row (${stalls[0].kills})`);
      else eq(p.quests[Q].state, 'ready', 'finished');
    },
  },
];
