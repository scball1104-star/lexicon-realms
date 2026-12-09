// Lane bounty10 (bots report punch list item 4): a quest or board bounty whose item comes only from foes the hero has
// outlevelled (5+ levels under him, src/sim/loot.js rollKill) could never be finished. A Scribe at level 14 killed 349
// thornbacks for bounty_wm_fangs and got no fang. The fix: a grey foe still drops an item a quest the hero holds needs
// (and nothing else). These tests hold it: the level 14 hero finishes the bounty through the real world, the grey rule
// still keeps every other drop, and the scan (qa/tests/_drop_trap_scan.mjs) finds no trapped quest or bounty.
import { assert, eq } from './_helpers.mjs';
import { createWorld, createRng } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { rollKill } from '../../src/sim/loot.js';
import { scanDropTraps } from './_drop_trap_scan.mjs';

let _C = null;
const content = () => _C || (_C = buildContent());

export const tests = [
  {
    name: 'bounty10: a level 14 hero takes Fangs for Garrick at the Willowmere board and finishes it by killing the valley thornbacks (level 5 to 6, grey to him)',
    fn() {
      const C = content();
      const w = createWorld({ seed: 77, content: C, day: 4 });
      const QS = w.quests;
      const id = 'bounty_wm_fangs';
      assert(QS.bountiesToday().includes(id), 'posted on day 4');
      const pipAt = Object.values(C.zones).flatMap((z) => (z.npcs || []).map((n) => ({ ...n, zone: z.id }))).find((n) => n.npc === 'pip');
      const pid = w.addPlayer({ name: 'Scribe', cls: 'warden', zone: pipAt.zone, x: pipAt.x, y: pipAt.y + 1, level: 14, questsDone: ['wm_name_twice'] });
      const p = w.get(pid);
      eq(p.level, 14, 'level 14');
      const pip = w.state.ents.find((e) => e.kind === 'npc' && e.template === 'pip');
      eq(QS.status(p, id), 'available', 'the board offers it to a level 14 hero');
      w.enqueue(pid, { t: 'quest_accept', quest: id, npc: pip.id });
      w.step();
      eq(QS.status(p, id), 'active', 'accepted');
      // every valley thornback stands 5+ levels under the hero
      const entry = C.mobs.thornback_wolf.loot.table.find((e) => e.item === 'thornback_fang');
      // the Whisperwood camp (valley, 5 to 6); since fangsbounty the Ford's 8 to 10 thornbacks drop it too (qa/tests/fangsbounty.test.mjs)
      const camp = C.spawns.filter((s) => s.mob === 'thornback_wolf' && s.region === 'valley' && s.level <= entry.maxLevel);
      assert(camp.length >= 3, 'the valley camp has fang thornbacks');
      assert(camp.every((s) => s.level - p.level <= -5), 'all of them grey to a level 14 hero');
      // kill fresh camp thornbacks through the world's own kill path (combat kill -> quest credit -> rollKill -> bag)
      let kills = 0;
      while (QS.status(p, id) !== 'ready' && kills < 120) {
        const s = camp[kills % camp.length];
        const m = w.internals.spawnMobEnt({ mob: 'thornback_wolf', zone: s.zone, x: s.x, y: s.y, level: s.level, temporary: true });
        p.zone = m.zone; p.x = m.x + 8 * 16; p.y = m.y;
        m.tagger = pid;
        w.internals.combat.kill(m, p);
        w.step();
        kills++;
      }
      eq(QS.status(p, id), 'ready', `six fangs after ${kills} kills (the base game gave none, ever)`);
      assert(kills <= 40, `about 12 kills at a 0.5 drop chance, took ${kills}`);
      // hand it in at Pip
      p.zone = pip.zone; p.x = pip.x + 8 * 16; p.y = pip.y;
      w.enqueue(pid, { t: 'quest_turnin', quest: id, choice: 0, npc: pip.id });
      w.step();
      eq(QS.status(p, id), 'done', 'handed in');
    },
  },
  {
    name: 'bounty10: a grey foe gives coin and only an item a held quest still needs; never junk, gear or a quest item nobody needs',
    fn() {
      const C = content();
      const rng = createRng(5);
      const hero = { kind: 'player', level: 14, cls: 'warden' };
      const wolf = { template: 'thornback_wolf', level: 6 };
      const seen = new Set();
      let fangs = 0;
      for (let i = 0; i < 400; i++) {
        const d = rollKill({ content: C, rng, questNeeds: (pl, item) => item === 'thornback_fang' }, wolf, hero);
        assert(d.gold >= 0, 'coin');
        for (const it of d.items) { seen.add(it.item); if (it.item === 'thornback_fang') fangs++; }
      }
      eq([...seen].join(','), 'thornback_fang', 'only the needed fang (no hide, junk pelt or gear)');
      assert(fangs > 120 && fangs < 280, `about half the kills (${fangs} of 400)`);
      for (let i = 0; i < 300; i++) eq(rollKill({ content: C, rng, questNeeds: () => false }, wolf, hero).items.length, 0, 'no quest needs it: coin only');
      // the entry's own level window still holds: since fangsbounty it is every thornback (5 to 10), so a level 11 never drops a fang
      for (let i = 0; i < 300; i++) assert(!rollKill({ content: C, rng, questNeeds: () => true }, { template: 'thornback_wolf', level: 11 }, hero).items.some((x) => x.item === 'thornback_fang'), 'fang maxLevel 10 kept');
      // a foe in range still drops as before: junk and gear can come, a quest item only while needed
      let other = 0;
      for (let i = 0; i < 400; i++) other += rollKill({ content: C, rng, questNeeds: () => false }, wolf, { kind: 'player', level: 6, cls: 'warden' }).items.length;
      assert(other > 0, 'a level 6 hero still gets junk and gear from a level 6 thornback');
    },
  },
  {
    name: 'bounty10: the drop trap scan finds no quest or board bounty a hero up to the level cap cannot finish',
    fn() {
      const r = scanDropTraps(content(), { rolls: 200 });
      assert(r.checked >= 50, `the scan saw the foe-loot collect objectives (${r.checked})`);
      eq(r.trapped.map((t) => `${t.quest} from L${t.from}`).join('; '), '', 'trapped quests');
    },
  },
];
