// botstuck (2026-12-06, backlog 27): a questing bot (qa/bot/lib/bot.mjs) must not stand still beside a pillar that hides
// its foe. Scribe seed 4 of the 40 to 45 bandrun stood at Keepers' Terrace [124,7] from minute 21 to the 300 minute cap:
// its grind target, the stationary Watch-Lamp at [127,12], is behind the 2-tile pillar at [124..125,10]. The fight walk
// tested sight from the tile's centre (seen), the fight tested it from the feet (not seen), so the walk said 'arrived' and
// the bot never moved or cast. This puts a level 40 Scribe on the same sub-tile spot with nothing else to do and checks
// that within 60 sim seconds it either hurts the lamp or walks away from it.
import { assert } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { createBot } from '../bot/lib/bot.mjs';
import { losBetween } from '../../src/sim/los.js';

export const tests = [
  { name: 'bot: a foe hidden from the feet (not the tile centre) is reached or left, not stared at (Terrace [124,7])', fn() {
    const content = buildContent();
    const Z = content.zones.keepers_terrace;
    const l = Z.lanterns.find((x) => x.id === 'kt_cloister');
    const questsDone = Object.keys(content.quests);
    const spec = { name: 'BotScribe', cls: 'scribe', look: 1, zone: 'keepers_terrace', x: 124, y: 7, lantern: { zone: 'keepers_terrace', id: l.id, x: l.x, y: l.y },
      home: { inn: content.startRealms.scribe.home }, lanternStone: true, newHero: false, level: 40, gearMode: 'design', designGear: null, gold: 0, questsDone,
      bags: ['starter_satchel', 'loom_bag'] };
    const world = createWorld({ seed: 1004, content });
    const bot = createBot({ world, content, cls: 'scribe', seed: 4, name: 'BotScribe', spec, opts: { stopLevel: 45, build: 'ellipsis_duelist' } });
    let events = world.step();          // the first step spawns the zone's camps
    const p = bot.me();
    p.x = 31749; p.y = 1996;
    p.bounties = { day: world.state.day | 0, done: Object.keys(content.quests).filter((q) => content.quests[q].bounty) };   // today's board done: grind           // the stuck run's feet: tile [124,7], off the tile's centre
    const lamp = world.state.ents.find((m) => m.kind === 'mob' && m.template === 'kt_watch_lamp' && m.zone === 'keepers_terrace' && Math.floor(m.x / 256) === 127 && Math.floor(m.y / 256) === 12);
    assert(lamp, 'the Watch-Lamp at [127,12] is spawned');
    lamp.x = 32640; lamp.y = 3312;     // where it stood in the stuck run (a stationary foe, placed inside its tile at spawn)
    // the trap itself (map fact): the tile centre sees the lamp, the stuck feet do not
    assert(losBetween(Z, (124 * 16 + 8) * 16, (7 * 16 + 12) * 16, lamp.x, lamp.y), 'tile [124,7] centre sees the lamp');
    assert(!losBetween(Z, p.x, p.y, lamp.x, lamp.y), 'the stuck feet do not see the lamp');
    const hp0 = lamp.hp;
    let ok = false;
    for (let i = 0; i < 1200 && !ok; i++) {
      bot.tick(events); events = world.step();
      const q = bot.me();
      ok = lamp.hp < hp0 || lamp.dead || Math.hypot(q.x - 31749, q.y - 1996) > 3 * 256;
    }
    assert(ok, `in 60 sim s the bot neither hurt the lamp nor moved 3 tiles (at ${(bot.me().x / 256).toFixed(2)},${(bot.me().y / 256).toFixed(2)}, dbg ${JSON.stringify(bot.dbg)})`);
  } },
];
