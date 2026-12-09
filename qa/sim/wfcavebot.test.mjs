// wfcavebot (backlog 69): the dungeon bot plays the Wayfinder like a player in a cave. She lays Briar Trap when a free foe
// is on her, steps back from a held or slowed foe (never toward the cave door, never past a cap well inside the foe's
// leash), walks back into a still boss's reach while it casts (src/sim/ai.js counts a long cast out of reach as "stuck"
// and evades), and a trapping build never dodges toward the door. Before: Falconer stood inside 2 tiles of Mother Mudge
// 96% of the fight and never trapped; Stormcaller died 29 times over 15 seeds (done/wayfindermudge.md bugs 2 and 3).
import { clearRun, stepBackDir } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { inJoin } from '../../src/sim/collision.js';

const TILE = 256;
const C = () => buildContent();
const at = (tx, ty, extra = {}) => ({ x: Math.round(tx * TILE), y: Math.round(ty * TILE), zone: 'rootcellar', dir: 'up', mx: 0, my: 0, ...extra });
const mudge = (tx, ty) => at(tx, ty, { template: 'mother_mudge', spawn: { x: 5248, y: 1520 }, ai: { mode: 'combat' } });
const step = (p, d) => at(p.x / TILE + d[0] * 2 / Math.hypot(...d), p.y / TILE + d[1] * 2 / Math.hypot(...d));
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const tests = [
  {
    name: 'wfcavebot: a step back from Mudge in her room widens the gap and stays in the room',
    fn() {
      const CC = C(), Z = CC.zones.rootcellar, p = at(20.5, 9.5), m = mudge(20.5, 8.5);
      const d = stepBackDir(Z, CC, p, [m], [m], m);
      if (!d) throw new Error('no step back from Mudge in the open room');
      const q = step(p, d);
      if (gap(q, m) <= gap(p, m)) throw new Error(`step ${d} does not widen the gap`);
      if (q.y / TILE > 14) throw new Error(`step ${d} leaves the room for the passage`);
    },
  },
  {
    name: 'wfcavebot: no step back ever ends within 4 tiles of the cave door',
    fn() {
      const CC = C(), Z = CC.zones.rootcellar;
      for (const [hx, hy, mx, my] of [[19.5, 24.5, 19.5, 23.0], [21.5, 23.5, 21.0, 22.0], [16.5, 22.5, 18.0, 22.0]]) {
        const p = at(hx, hy), m = mudge(mx, my), d = stepBackDir(Z, CC, p, [m], [m], m);
        if (!d) continue;
        const q = step(p, d), tx = Math.floor(q.x / TILE), ty = Math.floor((q.y - 1) / TILE);
        for (let ox = -4; ox <= 4; ox++) for (let oy = -4; oy <= 4; oy++) if (inJoin(Z, tx + ox, ty + oy)) throw new Error(`step ${d} from ${hx},${hy} ends by the door`);
      }
    },
  },
  {
    name: 'wfcavebot: two foes on either side never flip her between them (the step widens the smaller gap)',
    fn() {
      const CC = C(), Z = CC.zones.rootcellar, p = at(20.5, 9.5);
      const a = mudge(19.5, 9.5), b = at(21.5, 9.5, { template: 'cellar_piglet', spawn: { x: 5504, y: 2600 }, ai: { mode: 'combat' } });
      const d = stepBackDir(Z, CC, p, [a, b], [a, b], a);
      if (!d) return;
      if (d[0] !== 0) throw new Error(`step ${d} walks toward one of the two foes`);
    },
  },
  {
    name: 'wfcavebot: the Falconer traps Mudge, keeps out of 2 tiles most of the fight, and she never resets (Rootcellar 5, seed 1)',
    fn() {
      const fal = NAMED_ALL.wayfinder.find((b) => b.id === 'falconer');
      let traps = 0;
      const r = clearRun('rootcellar', 'wayfinder', 5, { build: fal, seed: 1, probe: (w, p, fight, ev) => {
        if (fight.some((m) => m.template === 'mother_mudge')) for (const e of ev) if (e.type === 'cast_start' && e.src === p.id && e.ability === 'wayfinder_briar_trap') traps++;
      } });
      if (!r.cleared || r.deaths > 0) throw new Error(`cleared ${r.cleared}, deaths ${r.deaths}`);
      if (traps < 2) throw new Error(`Briar Trap laid ${traps} times in the Mudge fight (want 2 or more)`);
      const close = r.closeTicks / r.bossTicks;
      if (!(close < 0.85)) throw new Error(`inside 2 tiles of Mudge ${(100 * close).toFixed(0)}% of the fight (before: 96%)`);
      if (r.resets) throw new Error(`Mudge leash-reset ${r.resets} times`);
    },
  },
  {
    name: 'wfcavebot: the Stormcaller clears Rootcellar 5 with at most 1 death on seeds 1-3 (before: 2 on each)',
    fn() {
      const st = NAMED_ALL.wayfinder.find((b) => b.id === 'stormcaller');
      for (const seed of [1, 2, 3]) {
        const r = clearRun('rootcellar', 'wayfinder', 5, { build: st, seed });
        if (!r.cleared || r.deaths > 1 || r.resets) throw new Error(`seed ${seed}: cleared ${r.cleared}, deaths ${r.deaths}, resets ${r.resets}`);
      }
    },
  },
];
