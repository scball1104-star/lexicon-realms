// Lane ktrespawn (BACKLOG 120): a Keepers' Terrace watch-lamp (kt_watch_lamp, speed 0, stationary) that a knockback or a
// pull moved off its spawn point could never walk home when it evaded: its 'reset' walk had speed 0, so it stayed in
// 'reset' for good, immune to every hit and never aggroing again (the bots' `unhittable_mob` kt_watch_lamp at [94,44]
// and [112,48]). The fix (src/sim/ai.js think, case 'reset'): a foe that cannot walk snaps home at once.
import { assert, eq, newWorld } from './_helpers.mjs';

export const tests = [
  {
    name: 'ktrespawn: a watch-lamp shoved off its spot and evading is home and idle again within a second, and aggroes a hero',
    fn() {
      const { world: w } = newWorld(5);
      const lamp = w.state.ents.find((e) => e.kind === 'mob' && e.template === 'kt_watch_lamp' && Math.floor(e.x / 256) === 94);
      assert(lamp, 'the Hour Garden north-east lamp is placed');
      const pid = w.addPlayer({ name: 'T', cls: 'warden', zone: 'keepers_terrace', x: 94, y: 70, level: 38 });
      lamp.x += 384;                         // where a 24 px knockback leaves it
      w.internals.ai.reset(lamp);
      eq(lamp.ai.mode, 'reset', 'evading');
      for (let i = 0; i < 20; i++) w.step();
      eq(lamp.ai.mode, 'idle', 'back to idle (before the fix it stayed in reset for good)');
      eq(lamp.x, lamp.spawn.x, 'home x'); eq(lamp.y, lamp.spawn.y, 'home y');
      const p = w.get(pid); p.x = lamp.x - 3 * 256; p.y = lamp.y;
      let aggro = false;
      for (let i = 0; i < 40 && !aggro; i++) { w.step(); aggro = !!(lamp.threat && lamp.threat[pid] != null); }
      assert(aggro, 'a hero 3 tiles from it is aggroed again');
    },
  },
];
