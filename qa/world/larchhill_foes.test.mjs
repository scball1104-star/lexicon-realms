// Larchhill's "unhittable" foes (backlog 58, lane greycourier; bots150 bug 3 and bug 6). The bots150 bot logged the Grey
// Courier of the Drovers' Gap pair (spawn [188,557]) as unhittable in 5 runs, plus single cases on lh_courier [464,329] and
// [471,365], lh_cudgel [123,550], lh_grub [839,352] and dr_ganger [581,400] in Drovers' Reach. These tests pin the game
// side: every such spawn stands on a free cell a hero can walk to, with open cells round it to fight from, and a level 25
// hero who walks up to the Gap courier really damages it (the full sim, real content, only player commands).
// The cause was the bot (reproduced 2026-12-07): its 45 s approach timer (qa/bot/lib/bot.mjs `pursuit`) outlived the kill,
// the respawned foe came back with the same id, and the first step toward it read as 45 s without damage.
import { assert, ZONES, content, reachable } from './_harness.mjs';
import { spotFree } from '../../src/sim/collision.js';
import { createWorld } from '../../src/sim/index.js';
import { SUB, TILE } from '../../src/sim/constants.js';
import { LH_EVENT } from '../../src/data/larchhill.js';

const FOES = [['larchhill', 'lh_courier'], ['larchhill', 'lh_cudgel'], ['larchhill', 'lh_grub'], ['drovers_reach', 'dr_ganger']];
const tileOf = (e) => [Math.floor(e.x / TILE), Math.floor((e.y - 1) / TILE)];

export const tests = [
  {
    name: 'larchhill foes: every Grey Courier (day, Drovers\' Gap, Night Post), Cudgel, Grub and Drovers\' Reach Ganger spawn is free, reachable on foot, and has open cells round it',
    fn() {
      let n = 0;
      for (const [zid, mob] of FOES) {
        const Z = ZONES[zid];
        assert(Z, `zone ${zid} loaded`);
        const ok = reachable(zid);
        const spots = (Z.spawns || []).filter((s) => s.mob === mob).map((s) => [s.x, s.y, 'day']);
        if (zid === LH_EVENT.zone) for (const s of LH_EVENT.spawns) if (s.mob === mob) spots.push([s.x, s.y, 'night']);
        assert(spots.length > 0, `${zid}: ${mob} has spawns`);
        for (const [x, y, when] of spots) {
          const at = `${zid} ${mob} (${when}) at ${x},${y}`;
          assert(Z.collision[y][x] === '.', `${at}: the spawn cell is walkable`);
          assert(spotFree(Z, x, y), `${at}: a body fits on the spawn cell`);
          assert(ok(x, y), `${at}: reachable on foot from the arrival`);
          // a hero has to stand beside it to swing: most of the 8 cells round it are walkable, reachable and free
          // (a Night Post spawn by the Grey Post's wall has a post or two beside it)
          let open = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && ok(x + dx, y + dy) && spotFree(Z, x + dx, y + dy)) open++;
          assert(open >= 5, `${at}: only ${open} of 8 cells round it open`);
          n++;
        }
      }
      assert(n >= 40, `checked ${n} spawns`);
      // the pair the bots150 bot named: two couriers at the Drovers' Gap, the second on [188,557]
      const gap = ZONES.larchhill.spawns.filter((s) => s.mob === 'lh_courier' && s.group === 'lh_gap_pair').map((s) => s.x + ',' + s.y);
      assert(gap.includes('188,557'), `the Gap pair still spawns on 188,557 (${gap.join(' ')})`);
    },
  },
  {
    name: 'larchhill foes: a level 25 Warden walking up to the Drovers\' Gap courier [188,557] hits it inside 6 s (bots150 bug 3 is not a game bug)',
    fn() {
      const C = content();
      const world = createWorld({ seed: 1003, content: C });
      const id = world.addPlayer({ name: 'Probe', cls: 'warden', look: 0, zone: 'larchhill', x: 178, y: 557,
        lantern: { zone: 'larchhill', id: 'lh_gap', x: 140, y: 572 }, home: { inn: 'lh_inn' }, lanternStone: true,
        newHero: false, level: 25, gearMode: 'design', designGear: null });
      for (let i = 0; i < 20; i++) world.step();
      const m = world.state.ents.find((e) => e.kind === 'mob' && e.zone === 'larchhill' && e.template === 'lh_courier'
        && e.spawn && Math.floor(e.spawn.x / TILE) === 188 && Math.floor((e.spawn.y - 1) / TILE) === 557);
      assert(m, 'the Gap courier of spawn 188,557 is up');
      const [mx, my] = tileOf(m);
      assert(Math.abs(mx - 188) <= 2 && Math.abs(my - 557) <= 2, `it stands by its spawn (${mx},${my})`);
      assert(m.faction === 'hostile' && !m.dead && m.hp === m.hpMax, 'a live hostile foe at full health');
      const p = world.get(id);
      world.enqueue(id, { t: 'target', id: m.id });
      world.enqueue(id, { t: 'attack', id: m.id });
      let held = null, hitAt = null, combatAt = null;
      for (let t = 0; t < 6 * 20 && hitAt == null; t++) {
        // walk straight at it like a player holding the keys, stop at arm's length
        const dx = m.x - p.x, dy = m.y - p.y;
        const want = [Math.abs(dx) > 20 * SUB ? Math.sign(dx) : 0, Math.abs(dy) > 8 * SUB ? Math.sign(dy) : 0];
        if (!held || held[0] !== want[0] || held[1] !== want[1]) {
          held = want;
          world.enqueue(id, want[0] || want[1] ? { t: 'move', dx: want[0], dy: want[1] } : { t: 'stop' });
        }
        for (const e of world.step()) if (e.type === 'damage' && e.src === id && e.dst === m.id && e.amount > 0) hitAt = t;
        if (combatAt == null && p.inCombat) combatAt = t;
      }
      assert(combatAt != null, 'the hero is in combat with it');
      assert(hitAt != null && m.hp < m.hpMax, `the hero damages it (hp ${m.hp}/${m.hpMax})`);
    },
  },
];
