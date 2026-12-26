// Lane lungeexit (backlog 114, done/wordstormtarn.md): a forced move (a wolf's Lunge throw, a knockback) carried a hero
// through a dungeon's exit join mid-fight, so the copy's boss reset and she was outside. src/sim/world.js moveEntity now
// stops a forced move at a join. Tarn Hollow: the arrival is 21,29 and the only exit join is 21-22,31 (2 tiles south).
// Checked here: the real Lunge data no longer moves her at all (knock3, BACKLOG 234) and she stays in the copy; a plain
// forced move toward the door stops at it; she still walks out through the same door; a forced move away from any join
// still runs its full distance.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { SUB, TILE } from '../../src/sim/constants.js';
import { feetTile, inJoin } from '../../src/sim/collision.js';

const C = buildContent();

/** A hero at 15 standing in her own Tarn Hollow copy at (tx, ty), facing `dir`; every foe in the copy is far north. */
function inTarn(tx = 21, ty = 30, dir = 'up') {
  const w = createWorld({ seed: 114, content: C });
  const id = w.addPlayer({ name: 'Ash', cls: 'scribe', level: 15 });
  w.step();
  const p = w.get(id);
  const zid = w.internals.dungeons.enter(p, 'tarn_hollow');
  p.zone = zid; p.x = tx * TILE + TILE / 2; p.y = (ty + 1) * TILE - SUB; p.dir = dir;
  const wolf = w.state.ents.find((e) => e.kind === 'mob' && e.zone === zid && e.template === 'hollow_wolf');
  return { w, p, zid, wolf, K: w.internals.combat };
}
const zoneEvents = (evs, id) => evs.filter((e) => e.type === 'zone' && e.id === id);

export const tests = [
  {
    name: 'lungeexit: a wolf Lunge (the live data) beside the exit join does not move the hero at all (knock3); she stays in the copy',
    fn() {
      const { w, p, zid, wolf, K } = inTarn(21, 29, 'up');
      const y0 = p.y;
      assert(wolf, 'a hollow wolf in the copy');
      wolf.x = p.x; wolf.y = p.y - 3 * TILE; wolf.dir = 'down';   // the wolf 3 tiles north, she faces it
      const ab = C.mobAbilities.mob_wolf_lunge;
      const move = ab.effects.filter((fx) => fx.type === 'move');
      eq(move.length, 1, 'Lunge has one move effect');
      const x0 = p.x;
      K.runEffects(wolf, move, { target: p, ab });
      assert(!p.forced, `knock3: the Lunge does not throw her (forced ${JSON.stringify(p.forced)})`);
      const evs = [];
      for (let i = 0; i < 40; i++) evs.push(...w.step());
      eq(zoneEvents(evs, p.id).length, 0, 'no zone change');
      eq(p.zone, zid, 'still in her Tarn Hollow copy');
      eq(inJoin(C.zones[zid], ...feetTile(p)), null, 'her feet are not in the join');
      assert(!p.forced, 'no throw running');
      eq(p.y, y0, 'knock3: not moved south toward the door (0 px)'); eq(p.x, x0, 'nor sideways');
    },
  },
  {
    // peydoor2 (BACKLOG 238): the way out is solid now; she goes out by its card (Go out, leave_zone), not by walking in
    name: 'lungeexit: a knockback toward the exit join stops at it; she goes out through the same door (Go out)',
    fn() {
      const { w, p, zid, K } = inTarn(22, 29, 'up');
      K.setForced(p, 0, 1, 64, 0.25);
      const evs = [];
      for (let i = 0; i < 30; i++) evs.push(...w.step());
      eq(zoneEvents(evs, p.id).length, 0, 'the knockback does not carry her out');
      eq(p.zone, zid, 'still in the copy after the knockback');
      // now she asks to go out (the way-out card's Go out): the door works
      w.enqueue(p.id, { t: 'leave_zone' });
      const walk = [];
      for (let i = 0; i < 60 && p.zone === zid; i++) walk.push(...w.step());
      const z = zoneEvents(walk, p.id);
      eq(z.length, 1, 'Go out through the join changes zone once');
      eq(z[0].from, zid, 'from the copy');
      eq(p.zone, 'world', 'she is outside on the moor');
    },
  },
  {
    name: 'lungeexit: a forced move with no join in the way runs its full distance (the stop is only at a door)',
    fn() {
      const { w, p, zid, K } = inTarn(22, 12, 'up');   // the open shrine floor, no join near
      const y0 = p.y;
      K.setForced(p, 0, 1, 64, 0.25);
      for (let i = 0; i < 30; i++) w.step();
      eq(p.zone, zid, 'same zone');
      eq(p.forced, null, 'the move ended');
      assert(Math.abs(p.y - y0 - 64 * SUB) <= 8 * SUB, `moved about 64 px south (moved ${(p.y - y0) / SUB} px)`);
    },
  },
];
