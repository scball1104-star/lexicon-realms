// duelistpull (backlog 125): in Tarn Hollow a wolf's Lunge throws the Scribe Duelist up to 64 px, and she stood still where
// she landed, so two or three throws put her in the next pack's aggro and it joined with the first still up (59 of 60 runs
// @15, 53 deaths over seeds 1 to 60). Now she steps away from an idle foe within a throw of its aggro while a Lunge foe is in
// the fight (duelistPullStep in qa/sim/dungeon_bot.mjs): no joined packs, 14 deaths.
import { clearRun, gateLimit, duelistPullStep } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const build = (id) => NAMED_ALL.scribe.find((b) => b.id === id);

export const tests = [
  {
    // before the rule: seed 56 had 2 deaths, the first with pack hollow_b joined onto hollow_a
    name: 'duelistpull: the Scribe Duelist clears Tarn Hollow at 15 on seed 56 with no second pack joining a fight, within her limit',
    fn() {
      const pack = (m) => (m.bossAdd ? null : m.spawn && m.spawn.group);
      const joined = new Set();
      const probe = (w, p, fight) => {
        const packs = [...new Set(fight.filter((m) => !m.dead).map(pack).filter(Boolean))];
        if (packs.length > 1) joined.add(packs.sort().join('+'));
      };
      const r = clearRun('tarn_hollow', 'scribe', 15, { build: build('ellipsis_duelist'), seed: 56, maxMin: 10, probe });
      if (!r.cleared) throw new Error('not cleared');
      if (joined.size) throw new Error(`packs joined in one fight: ${[...joined].join(', ')} (${r.deaths} deaths)`);
      const lim = gateLimit('tarn_hollow', 15, 'scribe', 'ellipsis_duelist');
      if (lim !== 1 || r.deaths > lim) throw new Error(`${r.deaths} deaths, limit ${lim} (expected limit 1)`);
    },
  },
  {
    name: 'duelistpull: the step is the Duelist\'s only, needs a Lunge foe in the fight and an idle foe within a throw of its aggro',
    fn() {
      const Z = { collision: Array.from({ length: 40 }, () => '.'.repeat(40)) };
      const C0 = { mobs: { wolf: { aggroRadius: 80, abilities: [{ id: 'mob_wolf_lunge' }] }, shade: { aggroRadius: 80, abilities: [] } } };
      const px = (n) => n * 16;                                             // 16 sub-units a pixel
      const at = (template, x, mode) => ({ template, x: px(x), y: px(320), ai: { mode } });
      const me = { x: px(200), y: px(320), cast: null };
      const step = ({ b = 'ellipsis_duelist', p = me, foe = 'wolf', gap = 150, mode = 'idle' } = {}) =>
        JSON.stringify(duelistPullStep(Z, C0, p, build(b), [at(foe, 180, 'combat')], [at('wolf', 200 + gap, mode)]));
      const is = (got, want, m) => { if (got !== want) throw new Error(`${m}: ${got}, expected ${want}`); };
      is(step(), '[-1,0]', 'an idle wolf 150 px east (aggro 80 + throw 64 + 16 = 160): step west');
      is(step({ gap: 170 }), 'null', 'an idle wolf 170 px east');
      is(step({ foe: 'shade' }), 'null', 'no Lunge foe in the fight');
      is(step({ mode: 'reset' }), 'null', 'a foe walking home');
      is(step({ p: { ...me, cast: {} } }), 'null', 'while she casts');
      for (const b of NAMED_ALL.scribe) if (b.id !== 'ellipsis_duelist') is(step({ b: b.id }), 'null', b.id);
    },
  },
];
