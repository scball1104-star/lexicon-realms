// Lane hurdlereach (BACKLOG 142, lampreach bug 1): the Endmarket raid's Pen Hurdle (em_hurdle) and Chain Ring
// (em_chain_ring) are speed 0 but neither `stationary` nor casters, so they took the melee branch of src/sim/ai.js combat,
// where `cannotReach` evaded them 3 s after a hero struck them from beyond melee reach, refilling each time: a Wayfinder
// at 120 px got 4 evades in 20 s and left them at full health. The fix (same family as row 127's caster fix): a foe that
// cannot walk stands like a stationary one; the 10 s leash clock (held while the hero keeps hurting it) resets it once
// the hero stops.
import { assert, eq, newWorld } from './_helpers.mjs';

/** The foe alone at level 30 on the Terrace lamp spot [112,48], a level 30 Wayfinder 120 px off (in Auto Shot reach). */
function alone(tpl) {
  const { world: w } = newWorld(5);
  const lamp = w.state.ents.find((e) => e.kind === 'mob' && e.template === 'kt_watch_lamp' && Math.floor(e.x / 256) === 112);
  assert(lamp, 'the Crossing Yard lamp at [112,48] is placed');
  const X = lamp.x, Y = lamp.y;
  for (const e of w.state.ents) if (e.kind === 'mob' && e.zone === 'keepers_terrace' && Math.hypot(e.x - X, e.y - Y) < 30 * 256) { e.dead = true; e.respawnAt = 1e9; }
  const m = w.internals.spawnMobEnt({ zone: 'keepers_terrace', mob: tpl, level: 30, x: 112, y: 48 });
  m.x = X; m.y = Y; m.spawn.x = X; m.spawn.y = Y;
  const pid = w.addPlayer({ name: 'T', cls: 'wayfinder', zone: 'keepers_terrace', x: 105, y: 49, level: 30 });
  const p = w.get(pid); p.x = X - 120 * 16; p.y = Y;
  w.enqueue(pid, { t: 'target', id: m.id }); w.enqueue(pid, { t: 'attack', id: m.id });
  return { w, m, pid, p };
}

export const tests = [
  ...['em_hurdle', 'em_chain_ring'].map((tpl) => ({
    name: `hurdlereach: a lone ${tpl} shot from 120 px stands and breaks (before the fix it evaded every 3 to 5 s and refilled)`,
    fn() {
      const { w, m, pid, p } = alone(tpl);
      let evades = 0;
      for (let i = 0; i < 20 * 120 && !m.dead; i++) {
        for (const e of w.step()) if (e.type === 'evade' && e.id === m.id) evades++;
        p.hp = p.hpMax;
        if (i % 40 === 0) w.enqueue(pid, { t: 'attack', id: m.id });
      }
      eq(evades, 0, 'evades while shot');
      assert(m.dead, `it breaks within 120 s (hp ${m.hp}/${m.hpMax}, mode ${m.ai.mode})`);
    },
  })),
  {
    name: 'hurdlereach: a Pen Hurdle hit once and then left alone holds for 10 s and resets (full health, idle) by 11.5 s',
    fn() {
      const { w, m, pid } = alone('em_hurdle');
      let i = 0;
      for (; i < 200 && m.hp === m.hpMax; i++) w.step();
      assert(m.hp < m.hpMax, 'the first shot lands');
      w.enqueue(pid, { t: 'target', id: null });          // the hero stops shooting and stays where she is
      const hit = i;
      for (; i < hit + 20 * 9; i++) w.step();
      eq(m.ai.mode, 'combat', 'still in the fight at 9 s (it does not evade on cannotReach)');
      for (; i < hit + 20 * 11.5; i++) w.step();
      assert(m.ai.mode === 'idle' || m.ai.mode === 'reset', `reset by 11.5 s (mode ${m.ai.mode})`);
      eq(m.hp, m.hpMax, 'refilled');
      assert(!m.threat || Object.keys(m.threat).length === 0, 'threat cleared');
    },
  },
];
