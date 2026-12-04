// Lane lfcamps (2026-12-04, BACKLOG 12): heroes died right after waking at a Millrace lantern because foe camps stood
// beside it (the Flood Lanes lantern mr_flood above all; also mr_weir and mr_chain_road). Every camp foe in the Millrace
// stands more than LANTERN_CLEAR (12) tiles from every Millrace lantern, in the built zone data, at the generator's camp
// spots and in a fresh world. (Lampfall was measured too and left as it was: its Scraper's Cut camp caused no respawn
// deaths in the runs; see D:\LQOnline\roadmap\done\lfcamps.md.)
import { assert } from './_harness.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { LANTERN_CLEAR, CAMPS } from '../../tools/maps/zone_millrace.mjs';

const T = 256;

export const tests = [
  {
    name: 'lfcamps: no Millrace camp foe spawns within 12 tiles of a Millrace lantern (built data and generator spots)',
    fn() {
      assert(LANTERN_CLEAR >= 12, `LANTERN_CLEAR ${LANTERN_CLEAR} is at least 12`);
      const Z = buildContent().zones.millrace;
      assert(Z && Z.lanterns.length >= 4, 'millrace has its lanterns');
      const campFoes = Z.spawns.filter((s) => s.camp);
      assert(campFoes.length >= CAMPS.length * 2 - 1, `camp foes are on the map (${campFoes.length})`);
      for (const l of Z.lanterns) {
        for (const s of campFoes) {
          const d = Math.hypot(s.x - l.x, s.y - l.y);
          assert(d > LANTERN_CLEAR, `${s.mob} of ${s.camp} at ${s.x},${s.y} is ${d.toFixed(1)} tiles from lantern ${l.id} (want more than ${LANTERN_CLEAR})`);
        }
        for (const c of CAMPS) {
          const d = Math.hypot(c.x - l.x, c.y - l.y);
          assert(d > LANTERN_CLEAR, `camp spot ${c.id} at ${c.x},${c.y} is ${d.toFixed(1)} tiles from lantern ${l.id}`);
        }
      }
    },
  },
  {
    name: 'lfcamps: in a fresh world every live Millrace camp foe stands clear of every Millrace lantern',
    fn() {
      const C = buildContent();
      const w = createWorld({ seed: 7, content: C });
      const ids = new Set(CAMPS.map((c) => c.id));
      const mobs = w.state.ents.filter((e) => e.kind === 'mob' && e.zone === 'millrace' && e.spawn && ids.has(e.spawn.group));
      assert(mobs.length > 0, 'camp foes spawned');
      for (const m of mobs) for (const l of C.zones.millrace.lanterns) {
        const d = Math.hypot(m.x / T - (l.x + 0.5), m.y / T - (l.y + 0.5));
        assert(d > LANTERN_CLEAR - 0.75, `${m.template} (${m.spawn.group}) ${d.toFixed(1)} tiles from lantern ${l.id}`);
      }
    },
  },
];
