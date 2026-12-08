// larchstuck (2026-12-07, backlog 59): a questing bot (qa/bot/lib/bot.mjs) must walk to an elite it is hunting even when
// the elite's own danger ring covers the walk's goal. bots150 Warden forge_reaver seed 3 (20 to 30) stood at Larchhill
// [617,546] from minute 102.8 to 110.8 on kill:lh_the_grey_captain:0, then drop:lh_the_grey_captain:1: at level 26 Sable
// (elite, level 25) makes every cell within 7 tiles of [432,340] cost +400, the camp spot hunt() walks to is inside it, the
// A* search ran out of its 200,000 node budget and walkTo said 'fail' every tick. At 27 Sable drops out of the danger grid
// (level under mine - 1) and every other 20 to 30 run, all at 27, walked there. Not a map trap: the bare collision grid has
// a 390-cell path. This puts a level 26 Warden on the stuck tile with only that quest and checks it heads for her.
import { assert } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { createBot } from '../bot/lib/bot.mjs';

const tileOf = (e) => [Math.floor(e.x / 256), Math.floor((e.y - 1) / 256)];

export const tests = [
  { name: 'bot: a level 26 Warden hunting Sable (elite 25) walks from Larchhill [617,546] toward her, not stands still', fn() {
    const content = buildContent();
    const Q = 'lh_the_grey_captain';
    const questsDone = Object.keys(content.quests).filter((q) => q !== Q);   // nothing else to take: every goal is this quest's
    const l = content.zones.larchhill.lanterns.find((x) => x.id === 'lh_cross');
    const spec = { name: 'BotWarden', cls: 'warden', look: 0, zone: 'larchhill', x: 617, y: 546, lantern: { zone: 'larchhill', id: l.id, x: l.x, y: l.y },
      home: { inn: content.startRealms.warden.home }, lanternStone: true, newHero: false, level: 26, gearMode: 'design', designGear: null, gold: 1300, questsDone,
      bags: ['starter_satchel', 'drovers_pack'] };
    const world = createWorld({ seed: 1003, content });
    const bot = createBot({ world, content, cls: 'warden', seed: 3, name: 'BotWarden', spec, opts: { stopLevel: 28, build: 'forge_reaver' } });
    const p = bot.me();
    world.quests.accept(p, Q);
    for (const q of Object.keys(p.quests)) if (q !== Q) delete p.quests[q];
    p.bounties = { day: world.state.day | 0, done: Object.keys(content.quests).filter((q) => content.quests[q].bounty) };
    assert(p.quests[Q] && p.quests[Q].state === 'active', 'the Grey Captain is active');
    // map fact: the camp spot is reachable on the bare grid from the stuck tile (no player trap)
    const raw = bot.nav.path('larchhill', 617, 546, (x, y) => Math.abs(x - 432) + Math.abs(y - 340) <= 2, [432, 340]);
    assert(raw && raw.length > 100, 'a bare-grid path from [617,546] to Sable\'s spot exists');
    const d0 = Math.hypot(617 - 432, 546 - 340);
    let events = world.step();
    for (let i = 0; i < 1200; i++) { bot.tick(events); events = world.step(); }   // 60 sim seconds
    const [x, y] = tileOf(bot.me());
    const d1 = Math.hypot(x - 432, y - 340);
    assert(bot.me().level === 26, 'still level 26 (the danger case)');
    assert(d1 < d0 - 30, `in 60 sim s the bot closed less than 30 tiles on Sable (from ${d0.toFixed(0)} to ${d1.toFixed(0)}, at ${x},${y}, dbg ${JSON.stringify(bot.dbg)})`);
    assert(bot.R.counters.dangerFallback > 0, 'the walk used the bare-ground fallback');
  } },
];
