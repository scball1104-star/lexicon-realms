// inkedretry (2026-12-14, backlog 150): every 45 to 50 run logged 13 to 20 `interactFail: inked`. The quest bot
// (qa/bot/lib/bot.mjs gather) chooses its goal again only every 2 s, so after a Far Margin survey mark's ink took and the
// note was in the bag it stood there and used the spent mark again every half second. Now it moves on at once. A mark inked
// earlier whose note a quest still needs must be used again (src/sim/margin_ink.js runs the cast again for the note).
import { assert } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { createBot, markSpent } from '../bot/lib/bot.mjs';

/** A level 46 Wayfinder at the Salt Pans lantern with one ink quest as its only quest, run until the quest is ready + 3 s. */
function inkRun(quest, margin) {
  const content = buildContent();
  const questsDone = Object.keys(content.quests).filter((q) => !content.quests[q].bounty && q !== quest);
  const l = content.zones.far_margin.lanterns.find((x) => x.id === 'fm_salt_pans');
  const spec = { name: 'BotWayfi', cls: 'wayfinder', look: 0, zone: 'far_margin', x: l.x, y: l.y + 2, lantern: { zone: 'far_margin', id: l.id, x: l.x, y: l.y },
    home: { inn: content.startRealms.wayfinder.home }, lanternStone: true, newHero: false, level: 46, gearMode: 'design', designGear: null, gold: 0, questsDone,
    bags: ['starter_satchel', 'loom_bag'], ...(margin ? { margin } : {}) };
  const world = createWorld({ seed: 1003, content });
  const bot = createBot({ world, content, cls: 'wayfinder', seed: 3, name: 'BotWayfi', spec, opts: { stopLevel: 50, build: 'falconer', legacy: false } });
  const p = bot.me();
  for (const q of Object.keys(p.quests || {})) delete p.quests[q];
  p.bounties = { day: world.state.day | 0, done: Object.keys(content.quests).filter((q) => content.quests[q].bounty) };
  world.quests.accept(p, quest);
  const inkedAtStart = (p.margin || []).slice();
  let events = world.step(), readyAt = null;
  for (let i = 0; i < 8 * 1200 && (readyAt === null || i < readyAt + 60); i++) {
    bot.tick(events); events = world.step();
    const s = bot.me().quests[quest];
    if (readyAt === null && (!s || s.state === 'ready')) readyAt = i;
  }
  return { bot, readyAt, inkedAtStart, fails: bot.R.counters.interactFail };
}

export const tests = [
  { name: 'bot: no "inked" retries once First Ink\'s mark is inked and its note is in the bag (inkedretry)', fn() {
    const r = inkRun('fm_first_ink');
    assert(r.readyAt !== null, 'First Ink ready inside 8 sim minutes');
    assert(!r.fails.inked, `the spent mark is left alone (inked fails: ${r.fails.inked})`);
  } },
  { name: 'bot: a mark inked earlier is still used when a quest needs its note (inkedretry)', fn() {
    const r = inkRun('fm_first_ink', ['fm_mark_pans_w']);
    assert(r.inkedAtStart.includes('fm_mark_pans_w'), 'the mark was inked before the quest');
    assert(r.readyAt !== null, 'the bot inks it again for the note');
    assert(!r.fails.inked, `and leaves it alone after (inked fails: ${r.fails.inked})`);
    assert(markSpent({ margin: ['a'] }, 'a', false) && !markSpent({ margin: ['a'] }, 'a', true), 'spent only when no note is needed');
    assert(!markSpent({ margin: ['a'] }, 'b', false) && !markSpent({}, 'a', false) && !markSpent({ margin: ['a'] }, null, false), 'not inked yet, or not a mark');
  } },
];
