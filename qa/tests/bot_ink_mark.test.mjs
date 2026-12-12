// fmbugs (2026-12-11, backlog 105, xppace bug 1): First Ink (fm_first_ink) asks for one item, the survey note
// fm_note_pans_w. No foe drops it and no gather node holds it: the game gives it when the hero inks the west Salt Pans
// mark (src/sim/margin_ink.js, content.inkQuests: interact with the mark's object, a 3 s cast). The qa bot (qa/bot/lib/bot.mjs
// nodeSources) knew nodes, drops and Lampfall's lamps only, so in 7 of 7 xppace runs it logged collect_no_source and never
// finished First Ink (which gates Far Margin quests #5 and #6). This puts a level 46 Wayfinder at the Salt Pans lantern with
// First Ink as its only quest and checks the bot walks to the mark, inks it and gets the note.
import { assert } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { createBot } from '../bot/lib/bot.mjs';

export const tests = [
  { name: 'bot: First Ink\'s survey note comes from inking the Salt Pans mark, and the bot finds it (fmnotepans)', fn() {
    const content = buildContent();
    const L = 46;
    // every story and side quest done except First Ink, every bounty done: First Ink is the bot's one quest goal
    const questsDone = Object.keys(content.quests).filter((q) => !content.quests[q].bounty && q !== 'fm_first_ink');
    const l = content.zones.far_margin.lanterns.find((x) => x.id === 'fm_salt_pans');
    const spec = { name: 'BotWayfi', cls: 'wayfinder', look: 0, zone: 'far_margin', x: l.x, y: l.y + 2, lantern: { zone: 'far_margin', id: l.id, x: l.x, y: l.y },
      home: { inn: content.startRealms.wayfinder.home }, lanternStone: true, newHero: false, level: L, gearMode: 'design', designGear: null, gold: 0, questsDone,
      bags: ['starter_satchel', 'loom_bag'] };
    const world = createWorld({ seed: 1003, content });
    const bot = createBot({ world, content, cls: 'wayfinder', seed: 3, name: 'BotWayfi', spec, opts: { stopLevel: 50, build: 'falconer', legacy: false } });
    const p = bot.me();
    for (const q of Object.keys(p.quests || {})) delete p.quests[q];
    p.bounties = { day: world.state.day | 0, done: Object.keys(content.quests).filter((q) => content.quests[q].bounty) };
    world.quests.accept(p, 'fm_first_ink');
    assert(p.quests.fm_first_ink && p.quests.fm_first_ink.state === 'active', 'First Ink is active');
    let events = world.step();
    let readyAt = null;
    for (let i = 0; i < 4 * 1200 && readyAt === null; i++) {   // up to 4 sim minutes
      bot.tick(events); events = world.step();
      const s = bot.me().quests.fm_first_ink;
      if (s && s.state === 'ready') readyAt = i;
    }
    const noSource = bot.R.violations.filter((v) => v.kind === 'collect_no_source' && v.item === 'fm_note_pans_w');
    assert(!noSource.length, `no collect_no_source for fm_note_pans_w (got ${noSource.length})`);
    assert(readyAt !== null, `First Ink ready inside 4 sim minutes (state ${JSON.stringify(bot.me().quests.fm_first_ink)}, inked ${JSON.stringify(bot.me().margin || [])}, goals ${JSON.stringify(bot.R.goalsLog.slice(-4))})`);
    assert((bot.me().margin || []).includes('fm_mark_pans_w'), 'the west Salt Pans mark is inked for the hero');
  } },
];
