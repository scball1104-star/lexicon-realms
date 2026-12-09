// Lane lampfalldeaths (backlog 76, bots150 bug 6): the Unlisted notice a hero from 80 px, not the casters' 96. In the
// bots150 runs the Unlisted was the zone's softest 1 v 1 foe yet in 68% of Lampfall deaths, by joining other fights;
// 20 same-seed band-start pairs at 42 to 44 with 80: 5.9 to 4.5 deaths an hour (D:/LQOnline/roadmap/done/lampfalldeaths.md).
import { assert, eq, content } from './_harness.mjs';
import { contentOnly45, run } from './_cap45.mjs';
import { createWorld } from '../../src/sim/index.js';
import { GATE } from '../../tools/maps/zone_lampfall.mjs';

const SUBT = 256;
const at = (e, tx, ty) => { e.x = tx * SUBT + 128; e.y = (ty + 1) * SUBT - 16; };

export const tests = [
  {
    name: 'lampfalldeaths: lf_unlisted aggroRadius is 80 in the content (one number; the chill and the rest unchanged)',
    fn() {
      const m = content().mobs.lf_unlisted;
      eq(m.aggroRadius, 80, 'lf_unlisted.aggroRadius');
      eq(m.flee, 0.15, 'flee unchanged');
      eq(m.abilities[0].id, 'mob_unlisted_chill', 'still casts the chill');
      eq(content().mobs.lf_wick_annet.aggroRadius, 96, 'Wick Annet (named) unchanged');
    },
  },
  {
    name: 'lampfalldeaths: a same-level Unlisted notices a hero in the dark at 80 x 1.5 = 120 px (was 144)',
    fn() {
      const w = createWorld({ seed: 3, content: contentOnly45('lampfall') });
      const id = w.addPlayer({ name: 'Ysa', cls: 'warden', zone: 'lampfall', x: GATE.arrive[0], y: GATE.arrive[1] });
      run(w, 3);
      const e = w.get(id), LP = w.internals.lamps, A = w.internals.ai;
      const un = w.state.ents.find((m) => m.kind === 'mob' && m.template === 'lf_unlisted' && m.spawn && m.spawn.group === 'lf_camp_uh_c');
      assert(un, 'an Unlisted at the Unlisted Houses camp');
      w.setLevel(id, un.level);
      at(e, Math.floor(un.x / SUBT) - 6, Math.floor(un.y / SUBT));
      assert(!LP.ringAt(e), 'the hero stands in the dark');
      const saved = w.internals.lamps; w.internals.lamps = null;
      const plain = A.aggroRadius(un, e);
      w.internals.lamps = saved;
      eq(plain, 80, 'same level, no lamp rule');
      assert(Math.abs(A.aggroRadius(un, e) - 120) < 0.01, `x1.5 in the dark: ${A.aggroRadius(un, e)}`);
    },
  },
];
