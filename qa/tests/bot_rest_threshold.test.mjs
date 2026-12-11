// terracebot (2026-12-11, backlog 99): the qa bot (qa/bot/lib/bot.mjs) sits to rest out of combat when health is under
// REST_AT. Keepers' Terrace deaths follow fights the bot is already losing: in the 21 terracedeaths A runs 75 of 91 deaths
// had 2+ foes on the bot and 72 of 88 came under 0.3 sim min after its last kill, so the bot that starts a pull healthier
// lasts longer when friends join. 0.65 -> 0.85: Terrace 5.84 -> 3.59 deaths/h on 21 same-seed pairs, 1.04x the minutes.
// This puts a level 18 Wayfinder out of combat at Odo's hut and checks the threshold both ways.
import { assert } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { createBot } from '../bot/lib/bot.mjs';

const REST_AT = 0.85;   // keep in step with qa/bot/lib/bot.mjs REST_AT

function botAt(hpFrac) {
  const content = buildContent();
  const l = content.zones.world.lanterns.find((x) => x.id === 'odos_hut');
  const spec = { name: 'BotWayfi', cls: 'wayfinder', look: 0, zone: 'world', x: l.x, y: l.y, lantern: { zone: 'world', id: l.id, x: l.x, y: l.y },
    home: { inn: content.startRealms.wayfinder.home }, lanternStone: true, newHero: false, level: 18, gearMode: 'design', designGear: null, gold: 0,
    bags: ['starter_satchel', 'drovers_pack'] };
  const world = createWorld({ seed: 1099, content });
  const bot = createBot({ world, content, cls: 'wayfinder', seed: 3, name: 'BotWayfi', spec, opts: { stopLevel: 20, build: 'stormcaller', legacy: false } });
  const p = bot.me();
  p.hp = Math.floor(p.hpMax * hpFrac);
  let events = world.step();
  for (let i = 0; i < 60; i++) { bot.tick(events); events = world.step(); }   // 3 sim seconds
  return bot;
}

export const tests = [
  { name: `bot: out of combat under ${REST_AT} health it sits to rest (terracebot)`, fn() {
    const bot = botAt(REST_AT - 0.04);
    assert(bot.R.counters.restSec > 0, `no rest at ${REST_AT - 0.04} health (restSec ${bot.R.counters.restSec}, sits ${bot.R.counters.sits})`);
    assert(bot.R.counters.sits >= 1, `rested but never sat (sits ${bot.R.counters.sits})`);
  } },
  { name: `bot: out of combat over ${REST_AT} health it does not stop to rest (terracebot)`, fn() {
    const bot = botAt(REST_AT + 0.04);
    assert(!(bot.R.counters.restSec > 0), `rested at ${REST_AT + 0.04} health (restSec ${bot.R.counters.restSec})`);
  } },
];
