// The XP trim (Scott 2026-11-23, "Trim the XP"): PROGRESSION.xpRate scales every grant a hero of level 1 to 19 earns,
// and the quest dialog's reward view shows the same trimmed number. The two Moor boars nearest Sorrel ship at 15.
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/world.js';
import { xpRate } from '../../src/sim/progression.js';

export const tests = [
  {
    name: 'xp rate: levels 1 to 3 earn 1.1 (peyfix), 4 to 19 earn the trimmed share (0.83, then 0.72), 20 to 29 full, 30 to 34 earn 0.9, 35 to 39 0.7, 40 to 44 0.6, 45 to 49 0.55 (namexp, BACKLOG 191), 50 full, and a grant is never rounded to 0',
    fn() {
      const C = buildContent();
      // lane peyfix (player note 2026-12-21): 1 to 19 a tenth higher than the full / 0.75 / 0.65 before it
      eq(xpRate(C.progression, 1), 1.1, '1.1 at 1 (never under full: Scott 2026-11-24)');
      eq(xpRate(C.progression, 3), 1.1, '1.1 at 3');
      const r = xpRate(C.progression, 4);
      assert(r > 0 && r < 1, 'a trim from level 4 to 19');
      eq(xpRate(C.progression, 9), r, 'same at 9');
      eq(r, 0.83, '4 to 9 at 0.83');
      eq(xpRate(C.progression, 10), 0.72, '10 to 19 at 0.72 (0.65 before peyfix)');
      eq(xpRate(C.progression, 19), 0.72, '0.72 at 19');
      eq(xpRate(C.progression, 20), 1, 'full at 20');
      // Phase 5 balance loop (tune1 2026-12-02, docs/design/BALANCE.md "XP pace by band"): 20 to 39 full, 40 to 44 at 0.7,
      // 45 to 50 was full again until BACKLOG 119 (below)
      for (let L = 20; L <= 29; L++) eq(xpRate(C.progression, L), 1, `full at ${L}`);
      // lane namexp (BACKLOG 191, 2026-12-18): with kill XP x1.3, 30 to 34 at 0.9, 35 to 39 at 0.7, 40 to 44 at 0.6, 45 to 49 at 0.55
      for (let L = 30; L <= 34; L++) eq(xpRate(C.progression, L), 0.9, `0.9 at ${L}`);
      // lane xprate3539 (BACKLOG 118, 2026-12-13): 35 to 39 at 0.85
      for (let L = 35; L <= 39; L++) eq(xpRate(C.progression, L), 0.7, `0.7 at ${L}`);
      for (let L = 40; L <= 44; L++) eq(xpRate(C.progression, L), 0.6, `0.6 at ${L}`);
      for (let L = 45; L <= 49; L++) eq(xpRate(C.progression, L), 0.55, `0.55 at ${L}`);   // BACKLOG 119 (xprate4549), then 191 (namexp)
      eq(xpRate(C.progression, 50), 1, 'full at 50 (the cap)');
      const w = createWorld({ seed: 7, content: C });
      const id = w.addPlayer({ name: 'Trim', cls: 'scribe', level: 4 });
      const e = w.state.ents.find((x) => x.id === id);
      const before = e.xp;
      eq(w.grantXp(id, 400, 'quest'), Math.round(400 * r), 'grant returns the trimmed amount');
      eq(e.xp - before, Math.round(400 * r), 'the hero gets the trimmed amount');
      assert(w.grantXp(id, 1, 'gather') >= 1, 'a tiny grant still gives 1');
    },
  },
  {
    name: 'xp rate: the two Gorse Boars nearest Sorrel are level 15, the heath keeps its 14s and 16s',
    fn() {
      const W = buildContent().zones.world;
      const boars = W.spawns.filter((s) => s.mob === 'gorse_boar' && s.region !== 'x');
      const at = (x, y) => boars.find((s) => s.x === x && s.y === y);
      eq(at(106, 64).level, 15, 'boar at 106,64');
      eq(at(116, 72).level, 15, 'boar at 116,72');
      eq(at(120, 62).level, 16, 'boar at 120,62 stays 16');
      eq(at(138, 66).level, 16, 'boar at 138,66 stays 16');
    },
  },
];
