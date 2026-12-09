// worldstuck (2026-12-09, backlog 79, bots150 bug 3): the qa bot (qa/bot/lib/bot.mjs grind()) stood on Odo's hut wake tile
// [107,21] for 3.5 to 9 sim minutes at level 17 to 18 (bots150 Wayfinder stormcaller s3 min 361 and 384, Warden forge_reaver
// s3 min 182; overworld14 band runs too). Not a map trap: open ground, paths to every camp. grind()'s first pass skips camps
// on ground where I died twice in 20 minutes; on the moor that left only the gorse boar camps, the pool broke there, then
// "a foe that killed me twice in 20 minutes" dropped the boars, and grind() returned with no target and no move. The second
// pass (hot ground allowed) was never tried. This puts a level 18 Wayfinder on the hut tile with the stormcaller's last 20
// minutes of deaths (bots150 run, minutes 343.8 to 356.8, shifted to end at now) and checks it walks off to grind.
import { assert } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { createBot } from '../bot/lib/bot.mjs';

const tileOf = (e) => [Math.floor(e.x / 256), Math.floor((e.y - 1) / 256)];
// [minutes before now, killer, goal, tile x, tile y] from b150_wayfinder_stormcaller_1-20_s3.json, deaths 337.3 to 357.3
const DEATHS = [
  [-13.53, 'page_binder', 'grind', 45, 27], [-13.03, 'tower_sentinel', 'grind', 121, 17], [-12.46, 'page_wraith', 'grind', 63, 26],
  [-10.13, 'drowned_clerk', 'grind', 53, 17], [-9.71, 'tower_sentinel', 'grind', 142, 19], [-8.99, 'gorse_boar', 'grind', 113, 60],
  [-8.4, 'drowned_clerk', 'grind', 48, 13], [-8.02, 'tower_sentinel', 'grind', 92, 11], [-6.43, 'tower_sentinel', 'grind', 146, 19],
  [-5.31, 'page_binder', 'grind', 122, 44], [-3.41, 'page_binder', 'grind', 122, 46], [-1.91, 'mist_wolf', 'grind', 30, 21],
  [-0.74, 'gorse_boar', 'grind', 145, 81], [-0.47, 'tower_sentinel', 'grind', 91, 13],
];

export const tests = [
  { name: 'bot: a level 18 Wayfinder waking at Odo\'s hut with every cool camp a recent killer still goes grinding (worldstuck)', fn() {
    const content = buildContent();
    const L = 18;
    const questsDone = Object.keys(content.quests).filter((q) => !content.quests[q].bounty);   // no quest goal: grind is all that is left
    const l = content.zones.world.lanterns.find((x) => x.id === 'odos_hut');
    const spec = { name: 'BotWayfi', cls: 'wayfinder', look: 0, zone: 'world', x: l.x, y: l.y, lantern: { zone: 'world', id: l.id, x: l.x, y: l.y },
      home: { inn: content.startRealms.wayfinder.home }, lanternStone: true, newHero: false, level: L, gearMode: 'design', designGear: null, gold: 0, questsDone,
      bags: ['starter_satchel', 'drovers_pack'] };
    const world = createWorld({ seed: 1003, content });
    const bot = createBot({ world, content, cls: 'wayfinder', seed: 3, name: 'BotWayfi', spec, opts: { stopLevel: 20, build: 'stormcaller', legacy: false } });
    const p = bot.me();
    for (const q of Object.keys(p.quests || {})) delete p.quests[q];
    p.bounties = { day: world.state.day | 0, done: Object.keys(content.quests).filter((q) => content.quests[q].bounty) };
    for (const [m, killer, goal, x, y] of DEATHS) bot.R.deaths.push({ min: m, level: L, zone: 'world', tile: [x, y], killer, goal });
    const [x0, y0] = tileOf(p);
    assert(x0 === 107 && y0 === 21, `starts on the hut wake tile (at ${x0},${y0})`);
    let events = world.step();
    for (let i = 0; i < 1200; i++) { bot.tick(events); events = world.step(); }   // 60 sim seconds
    const [x, y] = tileOf(bot.me());
    const moved = Math.hypot(x - 107, y - 21);
    assert(bot.R.deaths.length === DEATHS.length || moved > 0, 'sanity');
    assert(moved >= 8, `in 60 sim s the bot left the hut tile by under 8 tiles (at ${x},${y}, ${moved.toFixed(1)} tiles; goals ${JSON.stringify(bot.R.goalsLog.slice(-4))})`);
  } },
];
