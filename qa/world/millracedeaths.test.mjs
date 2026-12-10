// Lane millracedeaths (backlog 75, bots150 bug 4): the Name-Washer's Wash Out hits for 1.3 swings, not the casters' 1.6.
// In the bots150 30 to 35 runs (Scribe Ellipsis left out, row 77) the Name-Washer was in 55% of Millrace deaths and the
// last hit in a third, mostly by this cast; 18 same-seed band-start pairs at 32 to 34 with 1.3: 9.0 to 7.8 deaths an hour,
// leveling not slower (D:/LQOnline/roadmap/done/millracedeaths.md). Its notice range (96) was tried first and did nothing.
import { assert, eq, content } from './_harness.mjs';

export const tests = [
  {
    name: 'millracedeaths: mob_wash_out hits for 1.3 swings in the content (one number; the slow, the cast and the rest unchanged)',
    fn() {
      const C = content(), ab = C.mobAbilities.mob_wash_out;
      assert(ab, 'Wash Out is a mob ability');
      eq(ab.effects[0].type, 'damage', 'first effect is the hit');
      eq(ab.effects[0].mobHit, 1.3, 'mob_wash_out mobHit');
      eq(ab.effects[1].aura.id, 'washed_out', 'still slows');
      eq(ab.castTime, 2.0, 'still a 2 s cast');
      eq(C.mobAbilities.mob_chilling_touch.effects[0].mobHit, 1.6, 'the shared caster bolt it copies is unchanged');
      const M = C.mobs;
      eq(M.name_washer.abilities[0].id, 'mob_wash_out', 'the Name-Washer still casts it');
      eq(M.name_washer.aggroRadius, 96, 'Name-Washer notice range unchanged');
      eq(M.weir_count.aggroRadius, 96, 'the Weir-Count unchanged');
    },
  },
];
