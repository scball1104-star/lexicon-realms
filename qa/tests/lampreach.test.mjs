// Lane lampreach (BACKLOG 127, ktrespawn bug 1): a Keepers' Terrace watch-lamp (kt_watch_lamp: a caster with no bolt of
// its own, so its reach is mob_bolt's 112 px, and speed 0) shot by a Wayfinder from 113 to 144 px (Auto Shot reaches 144)
// fell to `chase` at speed 0, `cannotReach` called it stuck after 3 s and it evaded, refilling, every 3 to 5 s. It could
// not be killed and the hero stayed in combat for minutes, which held every camp round it from respawning. The fix
// (src/sim/ai.js combat, caster branch): a caster that cannot walk does not evade on cannotReach; it stands, and the 10 s
// leash clock (held while the hero keeps hurting it) resets it once the hero stops.
import { assert, eq, newWorld } from './_helpers.mjs';

function lampAlone() {
  const { world: w } = newWorld(5);
  const lamp = w.state.ents.find((e) => e.kind === 'mob' && e.template === 'kt_watch_lamp' && Math.floor(e.x / 256) === 112);
  assert(lamp, 'the Crossing Yard lamp at [112,48] is placed');
  // clear the camp round it so the lamp is alone
  for (const e of w.state.ents) if (e.kind === 'mob' && e !== lamp && e.zone === 'keepers_terrace' && Math.hypot(e.x - lamp.x, e.y - lamp.y) < 30 * 256) { e.dead = true; e.respawnAt = 1e9; }
  const pid = w.addPlayer({ name: 'T', cls: 'wayfinder', zone: 'keepers_terrace', x: 105, y: 49, level: 38 });
  const p = w.get(pid); p.x = lamp.x - 120 * 16; p.y = lamp.y;    // 120 px off: in Auto Shot reach, out of the lamp's
  w.enqueue(pid, { t: 'target', id: lamp.id }); w.enqueue(pid, { t: 'attack', id: lamp.id });
  return { w, lamp, pid, p };
}

export const tests = [
  {
    name: 'lampreach: a lone watch-lamp shot from 120 px stands and dies (before the fix it evaded every 3 to 5 s and refilled)',
    fn() {
      const { w, lamp, pid, p } = lampAlone();
      let evades = 0;
      for (let i = 0; i < 20 * 150 && !lamp.dead; i++) {
        for (const e of w.step()) if (e.type === 'evade' && e.id === lamp.id) evades++;
        p.hp = p.hpMax;
        if (i % 40 === 0) w.enqueue(pid, { t: 'attack', id: lamp.id });
      }
      eq(evades, 0, 'evades while shot');
      assert(lamp.dead, `the lamp dies within 150 s (hp ${lamp.hp}/${lamp.hpMax}, mode ${lamp.ai.mode})`);
    },
  },
  {
    name: 'lampreach: a watch-lamp hit once and then left alone holds for 10 s and resets (full health, idle) by 11.5 s',
    fn() {
      const { w, lamp, pid } = lampAlone();
      let i = 0;
      for (; i < 200 && lamp.hp === lamp.hpMax; i++) w.step();
      assert(lamp.hp < lamp.hpMax, 'the first shot lands');
      w.enqueue(pid, { t: 'target', id: null });          // the hero stops shooting and stays where she is
      const hit = i;
      for (; i < hit + 20 * 9; i++) w.step();
      eq(lamp.ai.mode, 'combat', 'still in the fight at 9 s (it does not evade on cannotReach)');
      for (; i < hit + 20 * 11.5; i++) w.step();
      assert(lamp.ai.mode === 'idle' || lamp.ai.mode === 'reset', `reset by 11.5 s (mode ${lamp.ai.mode})`);
      eq(lamp.hp, lamp.hpMax, 'refilled');
      assert(!lamp.threat || Object.keys(lamp.threat).length === 0, 'threat cleared');
    },
  },
];
