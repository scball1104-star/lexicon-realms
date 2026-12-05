// Lane respawnsafe (2026-12-04, BACKLOG 23): a hero who woke at a lantern rode straight back into the foes round her
// grind and died again within seconds (a Wayfinder bot at lf_lamp_road). The sim rule: for death.wakeGrace s after you
// wake, foes do not notice you on their own. It ends the moment you hit a foe (or heal in a fight); a foe you hit fights
// at once. A hero who has not died is noticed as she always was.
import { assert, duelWorld, addMob, stepN, place } from '../sim/_fixtures.mjs';
import { PROGRESSION } from '../../src/data/progression.js';

const HZ = 20;
const GRACE = PROGRESSION.death.wakeGrace ?? 10;   // ?? 10: on a tree without the rule the quiet window is still tested

/** A level 10 Warden at 1 hp beside a level 12 brute: it kills her and she wakes at the arena lantern (5, 25). */
function woke() {
  const d = duelWorld({ cls: 'warden', level: 10, x: 30, y: 15 });
  const { world, p } = d;
  p.lantern = { zone: 'arena', id: 'arena_post', x: 5, y: 25 };
  addMob(world, 'brute_12', 32, 15);
  p.hp = 1;
  let wokeAt = null;
  stepN(world, 40 * HZ, (evs) => { if (evs.some((e) => e.type === 'respawn' && e.id === p.id)) wokeAt = world.tick; return wokeAt == null; });
  assert(wokeAt != null, 'the brute killed her and she woke');
  return { ...d, wokeAt };
}

const engagedBy = (evs, mob, pid) => evs.some((e) => e.type === 'threat' && e.mob === mob.id && e.top === pid);

export const tests = [
  {
    name: 'respawnsafe: wakeGrace is a few seconds',
    fn() {
      const v = PROGRESSION.death.wakeGrace;
      assert(v >= 5 && v <= 20, `death.wakeGrace ${v} s is between 5 and 20`);
    },
  },
  {
    name: 'respawnsafe: a foe beside the lantern does not notice a hero who just woke, until wakeGrace runs out',
    fn() {
      const { world, p, wokeAt } = woke();
      const m = addMob(world, 'brute_12', 8, 25);          // 3 tiles from where she wakes: well inside its notice range
      const quiet = stepN(world, Math.max(0, wokeAt + (GRACE - 1) * HZ - world.tick));
      assert(!engagedBy(quiet, m, p.id), 'the foe left her alone inside wakeGrace');
      assert(!p.dead && p.hp === p.hpMax, 'she is alive and whole');
      const after = stepN(world, 3 * HZ);
      assert(engagedBy(after, m, p.id), 'once wakeGrace is over the foe notices her, as any foe would');
    },
  },
  {
    name: 'respawnsafe: hit a foe while the grace lasts and it ends: that foe fights, and the others see you again',
    fn() {
      const { world, pid, p } = woke();
      const m = addMob(world, 'brute_12', 6, 25);          // in melee reach of the lantern
      const o = addMob(world, 'armored_12', 5, 22);        // another family, 3 tiles off: not pulled by m's call
      stepN(world, HZ);
      world.enqueue(pid, { t: 'attack', id: m.id });
      const evs = stepN(world, 3 * HZ);
      assert(engagedBy(evs, m, p.id) || m.ai.mode === 'combat', `the hit foe fights (mode ${m.ai.mode})`);
      assert(engagedBy(evs, o, p.id) || o.ai.mode === 'combat', `the grace is over for the other foe too (mode ${o.ai.mode})`);
    },
  },
  {
    name: 'respawnsafe: a hero who has not died is noticed at once',
    fn() {
      const { world, p } = duelWorld({ cls: 'warden', level: 10, x: 10, y: 15 });
      const m = addMob(world, 'brute_12', 13, 15);
      place(p, 10, 15);
      const evs = stepN(world, 2 * HZ);
      assert(engagedBy(evs, m, p.id), 'the foe engaged her');
    },
  },
];
