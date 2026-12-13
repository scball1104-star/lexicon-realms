// mendermeleeswing (backlog 133): the dungeon clear bot starts the Battle Mender's auto-attack. She is a melee build
// (b.melee) but RANGED.mender kept the bot from ever sending `attack`, and no Mender spell is physical, so she walked into
// melee and never swung her rod (0 auto damage on every dungeon boss; done/battlemenderkindle.md bug 1). The bot now sends
// `attack` for a melee Mender on retarget and at the pull. The other Mender builds keep casting from range, no swing.
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const swingRun = (id) => {
  const build = NAMED_ALL.mender.find((b) => b.id === id);
  let auto = 0;
  const probe = (w, p, fight, ev) => { for (const e of ev) if (e.type === 'damage' && e.amount > 0 && e.src === p.id && e.ability === 'auto') auto += e.amount; };
  const r = clearRun('rootcellar', 'mender', 5, { build, seed: 1, probe });
  return { r, auto };
};

export const tests = [
  {
    name: 'mendermeleeswing: the Battle Mender swings her rod in a dungeon (the Root Cellar at 5, seed 1: auto damage above 0; before: 0)',
    fn() {
      const { r, auto } = swingRun('battle_mender');
      if (!r.cleared) throw new Error('not cleared');
      if (!(auto > 0)) throw new Error(`auto-attack damage ${auto} (the bot never started her swing)`);
    },
  },
  {
    name: 'mendermeleeswing: a ranged Mender build (Tidehammer) still never swings in a dungeon (the Root Cellar at 5, seed 1)',
    fn() {
      const { r, auto } = swingRun('tidehammer');
      if (!r.cleared) throw new Error('not cleared');
      if (auto !== 0) throw new Error(`auto-attack damage ${auto} (a ranged Mender build should not swing)`);
    },
  },
];
