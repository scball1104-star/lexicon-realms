// Lane knock3 (BACKLOG 234, 2026-12-24). The player who asked for knock2 said "I just think there should be no knockback.
// Period" and asked for a cast pushback instead (0.5 s for a knockback ability). Scott: "It shouldn't throw you more than
// two tiles." src/sim/combat.js: a foe's leap that would move a hero, its knockback and its pull now never move her and
// never break her cast (knockHero). If she is casting, a knock pushes the cast back 0.5 s; a hit keeps the old 0.25 s, at
// most twice a cast; a hero's cast is pushed back 1 s at most in all. A knock never pushes the bar back past its start
// (knock3 attempt 3: a Ram Charge comes as her bolt lands, so a full 0.5 s on a cast just begun cost the Barrow's Scribe
// Wordstorm; dodgetie seeds 1 to 3 went 0 to 3 deaths). The foe springs back off her by the throw's distance
// (a charging foe stops that much short), so the gap the throw made is kept without carrying her anywhere.
// Checked here: no foe ability in the data moves a hero; the foe springs back instead; 0.25 s a hit, twice at most; 0.5 s a
// knock (a Lunge and a Ram Charge, which both hit and knock, push 0.5 s, not 0.75); the 1 s cap per cast, fresh on the next
// cast; a knock early in a cast pushes the bar back to its start, not past it; no stun is added; a hero's own knockback on a foe and a foe's cast are unchanged.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { SUB, TILE } from '../../src/sim/constants.js';

const C = buildContent();
const HIT = 5, KNOCK = 10, CAP = 20;   // ticks at 20 Hz: 0.25 s, 0.5 s, 1 s

/** A Scribe at 15 in her own Tarn Hollow copy on the open shrine floor, too tough to die here; the copy's wolves. */
function inTarn() {
  const w = createWorld({ seed: 234, content: C });
  const id = w.addPlayer({ name: 'Ash', cls: 'scribe', level: 15 });
  w.step();
  const p = w.get(id);
  const zid = w.internals.dungeons.enter(p, 'tarn_hollow');
  p.zone = zid; p.x = 22 * TILE + TILE / 2; p.y = 13 * TILE - SUB; p.dir = 'right';
  p.hpMax = 1e6; p.hp = 1e6;
  const wolves = w.state.ents.filter((e) => e.kind === 'mob' && e.zone === zid && e.template === 'hollow_wolf');
  for (const m of wolves) { m.hpMax = 1e6; m.hp = 1e6; }
  return { w, p, zid, wolves, K: w.internals.combat };
}
/** Start a 3 s cast on `p`, `done` ticks in (1.5 s by default), that nothing else touches (the test owns the bar). */
function casting(w, p, ability = 'scribe_inkbolt', done = 30) {
  p.cast = { ability, target: null, startTick: w.tick - done, endTick: w.tick - done + 60, kind: 'cast', pushes: 0 };
  return p.cast;
}
const pushed = (c) => c.endTick - c.startTick - 60;
const px = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / SUB;
const moveFx = (ab) => (ab.effects || []).filter((fx) => fx.type === 'move');
/** Foe abilities whose move effect lands on the target, not on the foe itself (a leap with no `to`, a knockback, a pull). */
const throwers = Object.values(C.mobAbilities).filter((ab) => moveFx(ab).some((fx) => fx.kind === 'knockback' || fx.kind === 'pull' || (fx.kind === 'leap' && fx.to !== 'self')));

export const tests = [
  {
    name: 'knock3: no foe ability in the data moves a hero (every Lunge, knockback and pull, run in full on her)',
    fn() {
      assert(throwers.length >= 10, `the data has the throwing foe abilities (${throwers.map((a) => a.id).join(', ')})`);
      for (const ab of throwers) {
        const { w, p, wolves, K } = inTarn();
        const wolf = wolves[0];
        wolf.x = p.x - 3 * TILE; wolf.y = p.y;
        const at = { x: p.x, y: p.y };
        K.runEffects(wolf, ab.effects, { target: p, ab, abId: ab.id });
        assert(!p.forced, `${ab.id}: no forced move on her`);
        for (let i = 0; i < 30; i++) w.step();
        eq(p.x, at.x, `${ab.id}: x unchanged`); eq(p.y, at.y, `${ab.id}: y unchanged`);
      }
      // a foe's pull (none in the data today) does not move her either
      const { w, p, wolves, K } = inTarn();
      const wolf = wolves[0];
      wolf.x = p.x - 4 * TILE; wolf.y = p.y;
      const at = { x: p.x, y: p.y };
      K.runEffects(wolf, [{ type: 'move', to: 'target', kind: 'pull', time: 0.3 }], { target: p });
      for (let i = 0; i < 20; i++) w.step();
      eq(p.x, at.x, 'pull: x unchanged'); eq(p.y, at.y, 'pull: y unchanged');
    },
  },
  {
    name: 'knock3: the foe springs back off her instead (a Lunge: 4 tiles away from her; a Ram Charge stops 2 tiles short)',
    fn() {
      const { w, p, wolves, K } = inTarn();
      const lunge = C.mobAbilities.mob_wolf_lunge;
      const wolf = wolves[0];
      wolf.x = p.x - 3.5 * TILE; wolf.y = p.y; wolf.forced = null;
      const gap0 = px(wolf, p);
      K.runEffects(wolf, lunge.effects, { target: p, ab: lunge, abId: lunge.id });
      assert(wolf.forced && wolf.forced.vx < 0, 'the wolf springs west, away from her');
      let gap = gap0;
      for (let i = 0; i < 8; i++) { w.step(); gap = Math.max(gap, px(wolf, p)); }
      assert(gap - gap0 >= 60 && gap - gap0 <= 66, `the gap grew by the Lunge's 64 px (${(gap - gap0).toFixed(1)})`);
      // a Ram Charge: the ram charges, hits and knocks; it stops 32 px short of her instead of throwing her 32 px
      const ram = C.mobAbilities.mob_ram_charge;
      const r2 = inTarn();
      const m = r2.wolves[1];
      m.x = r2.p.x - 6 * TILE; m.y = r2.p.y; m.forced = null;
      const her = { x: r2.p.x, y: r2.p.y };
      r2.K.runEffects(m, ram.effects, { target: r2.p, ab: ram, abId: ram.id });
      for (let i = 0; i < 40 && m.forced; i++) r2.w.step();
      const end = px(m, r2.p);
      assert(end >= 20 + 32 - 4 && end <= 20 + 32 + 4, `the ram ends about 52 px from her (charge stops 20 px off, plus 32): ${end.toFixed(1)}`);
      eq(r2.p.x, her.x, 'she is where she was (x)'); eq(r2.p.y, her.y, 'she is where she was (y)');
    },
  },
  {
    name: 'knock3: a hero\'s own knockback on a foe still moves it (only foes lost the throw)',
    fn() {
      const { w, p, wolves, K } = inTarn();
      const foe = wolves[1];
      foe.x = p.x + 2 * TILE; foe.y = p.y; foe.forced = null;
      const x0 = foe.x;
      K.runEffects(p, [{ type: 'move', to: 'target', kind: 'knockback', distance: 48, time: 0.25 }], { target: foe });
      assert(foe.forced, 'the wolf is knocked back');
      let far = 0;
      for (let i = 0; i < 10; i++) { w.step(); far = Math.max(far, (foe.x - x0) / SUB); }
      assert(far >= 40, `her 48 px knockback moved the wolf ${far.toFixed(1)} px`);
    },
  },
  {
    name: 'knock3: a foe hit pushes a hero\'s cast back 0.25 s, at most twice a cast (unchanged)',
    fn() {
      const { w, p, wolves, K } = inTarn();
      const c = casting(w, p);
      K.dealDamage(wolves[0], p, 5, { ability: 'test', school: 'physical' });
      eq(pushed(c), HIT, 'one hit: 0.25 s');
      K.dealDamage(wolves[1], p, 5, { ability: 'test', school: 'physical' });
      K.dealDamage(wolves[2], p, 5, { ability: 'test', school: 'physical' });
      eq(pushed(c), 2 * HIT, 'three hits: 0.5 s (two count)');
      K.dealDamage(wolves[0], p, 5, { ability: 'test', school: 'physical', periodic: true });
      eq(pushed(c), 2 * HIT, 'a periodic tick does not push');
    },
  },
  {
    name: 'knock3: a foe knockback ability pushes her cast back 0.5 s and does not break it (Lunge and Ram Charge: 0.5, not 0.75)',
    fn() {
      for (const id of ['mob_wolf_lunge', 'mob_ram_charge']) {
        const { w, p, wolves, K } = inTarn();
        const ab = C.mobAbilities[id];
        const wolf = wolves[0];
        wolf.x = p.x - 3 * TILE; wolf.y = p.y;
        const c = casting(w, p);
        K.runEffects(wolf, ab.effects, { target: p, ab, abId: ab.id });
        assert(p.cast === c, `${id}: her cast is not broken`);
        eq(pushed(c), KNOCK, `${id}: hit and knock in one ability push 0.5 s`);
        const auras = p.auras.filter((a) => a.def.flags && a.def.flags.some((f) => f === 'stun' || f === 'incapacitate' || f === 'root'));
        eq(auras.length, 0, `${id}: no stun or root is added (none in the data)`);
      }
      // a bare knockback on a hero who is not casting: no move, no cast, no new aura
      const { w, p, wolves, K } = inTarn();
      const n = p.auras.length;
      K.runEffects(wolves[0], [{ type: 'move', to: 'target', kind: 'knockback', distance: 32 }], { target: p });
      eq(p.cast, null, 'not casting: nothing to push');
      eq(p.auras.length, n, 'not casting: no aura added');
      assert(!p.forced, 'not casting: not moved');
    },
  },
  {
    name: 'knock3: a knock early in a cast pushes the bar back to its start, not past it (a hit is not limited this way)',
    fn() {
      const knock = [{ type: 'move', to: 'target', kind: 'knockback', distance: 32 }];
      // 0.15 s into the cast: a knock pushes 0.15 s; a second knock in the same cast finds the bar at its start and adds nothing
      let { w, p, wolves, K } = inTarn();
      let c = casting(w, p, 'scribe_inkbolt', 3);
      K.runEffects(wolves[0], knock, { target: p });
      eq(pushed(c), 3, 'a knock 0.15 s in: pushed 0.15 s, back to the start');
      K.runEffects(wolves[1], knock, { target: p });
      eq(pushed(c), 3, 'the bar is at its start: a second knock adds nothing');
      K.dealDamage(wolves[2], p, 5, { ability: 'test', school: 'physical' });
      eq(pushed(c), 3 + HIT, 'a hit still pushes its 0.25 s');
      // a Ram Charge (hit and knock in one) 0.1 s into a cast: the hit's 0.25 s, the bigger of the two
      ({ w, p, wolves, K } = inTarn());
      const ram = C.mobAbilities.mob_ram_charge;
      wolves[0].x = p.x - 3 * TILE; wolves[0].y = p.y;
      c = casting(w, p, 'scribe_inkbolt', 2);
      K.runEffects(wolves[0], ram.effects, { target: p, ab: ram, abId: ram.id });
      assert(p.cast === c, 'her cast is not broken');
      eq(pushed(c), HIT, 'a Ram Charge 0.1 s in: 0.25 s (its hit), not more');
      // at the very start of a cast a knock adds nothing
      ({ w, p, wolves, K } = inTarn());
      c = casting(w, p, 'scribe_inkbolt', 0);
      K.runEffects(wolves[0], knock, { target: p });
      eq(pushed(c), 0, 'a knock on the tick the cast began: nothing');
    },
  },
  {
    name: 'knock3: pushback stops at 1 s per cast (a pack cannot hold her bar); the next cast starts fresh',
    fn() {
      const { w, p, wolves, K } = inTarn();
      const knock = [{ type: 'move', to: 'target', kind: 'knockback', distance: 32 }];
      let c = casting(w, p);
      for (const wolf of wolves.slice(0, 3)) K.runEffects(wolf, knock, { target: p });
      eq(pushed(c), CAP, 'three knocks: 1 s, not 1.5 s');
      K.dealDamage(wolves[3], p, 5, { ability: 'test', school: 'physical' });
      eq(pushed(c), CAP, 'a hit after the cap: still 1 s');
      // two hits and two knocks on a fresh cast: 0.5 + 0.5 reaches the cap, the second knock adds nothing
      w.step();
      c = casting(w, p);
      K.dealDamage(wolves[0], p, 5, { ability: 'test', school: 'physical' });
      K.dealDamage(wolves[1], p, 5, { ability: 'test', school: 'physical' });
      K.runEffects(wolves[2], knock, { target: p });
      K.runEffects(wolves[3], knock, { target: p });
      eq(pushed(c), CAP, 'fresh cast, two hits and two knocks: 1 s');
    },
  },
  {
    name: 'knock3: a foe\'s cast keeps the old rule, 0.25 s a hit, at most twice',
    fn() {
      const { w, p, wolves, K } = inTarn();
      const m = wolves[0];
      m.cast = { ability: 'mob_ink_spit', target: p.id, startTick: w.tick, endTick: w.tick + 40, kind: 'cast', pushes: 0 };
      for (let i = 0; i < 3; i++) K.dealDamage(p, m, 5, { ability: 'test', school: 'ink' });
      eq(m.cast.endTick - w.tick - 40, 10, 'two pushes of 5 ticks');
    },
  },
];
