// midjoin (2026-12-13, backlog 131; ktrespawn bug 3): walkTo's "push on into the join" step (qa/bot/lib/bot.mjs joinPush)
// worked the push out from the map edge only, so a mid-map join gave (0,0). The d4c40a3 Warden shieldwheel 35-40 s3 run stood
// at world [156,17], one cell below the Terrace join (x 156, y 14 to 16), for 4.8 sim minutes. These check that every
// mid-map, non-door join gets a push that crosses it from each walkable side cell, and that edge joins push as before.
import { assert } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { cellAt, inJoin } from '../../src/sim/collision.js';
import { joinPush } from '../bot/lib/bot.mjs';

const edgeRule = (j, Z) => [j.x === 0 ? -1 : j.x >= Z.w - 1 ? 1 : 0, j.y === 0 ? -1 : j.y >= Z.h - 1 ? 1 : 0];
const onEdge = (j, Z) => j.x === 0 || j.y === 0 || j.x + j.w >= Z.w || j.y + j.h >= Z.h;

export const tests = [
  { name: 'bot: walkTo join push, edge joins unchanged, mid-map joins point at the join rect', fn() {
    const C = buildContent();
    let mid = 0, edge = 0;
    for (const Z of Object.values(C.zones)) for (const j of Z.joins || []) {
      if (!C.zones[j.to] || j.door) continue;
      if (onEdge(j, Z)) { edge++; for (const [x, y] of [[j.x, j.y], [j.x + 1, j.y + 1], [j.x - 1, j.y - 1]]) assert(String(joinPush(j, Z, x, y)) === String(edgeRule(j, Z)), `edge join ${Z.id}->${j.to} push changed`); continue; }
      mid++;
      for (let y = j.y - 1; y <= j.y + j.h; y++) for (let x = j.x - 1; x <= j.x + j.w; x++) {
        const side = (x >= j.x && x < j.x + j.w) !== (y >= j.y && y < j.y + j.h);
        if (!side || cellAt(Z, x, y) !== '.' || inJoin(Z, x, y)) continue;
        const [dx, dy] = joinPush(j, Z, x, y);
        assert(inJoin(Z, x + dx, y + dy) === j, `${Z.id}->${j.to}: push (${dx},${dy}) from [${x},${y}] does not step into the join`);
      }
    }
    assert(mid >= 19, `expected the 19 mid-map joins, found ${mid}`);
    assert(edge > 0, 'some edge joins');
    assert(String(joinPush({ x: 10, y: 10, w: 1, h: 1, dir: 'up' }, { w: 100, h: 100 }, 10, 10)) === '0,-1', 'inside the rect: the join dir');
  } },
  { name: 'bot: a hero at world [156,17] holding the join push reaches the Keepers\' Terrace (ktrespawn bug 3 spot)', fn() {
    const C = buildContent();
    const Z = C.zones.world;
    const j = Z.joins.find((x) => x.to === 'keepers_terrace' && x.x === 156);
    assert(j, 'the world join to the Terrace at x 156');
    const world = createWorld({ seed: 1003, content: C });
    const id = world.addPlayer({ name: 'BotWarden', cls: 'warden', look: 0, zone: 'world', x: 156, y: 17, level: 40, newHero: false, lanternStone: true, questsDone: Object.keys(C.quests) });
    world.step();
    const p = world.get(id);
    p.x = Math.round(156.35 * 256); p.y = Math.round(17.02 * 256);   // the stuck run's feet
    const [dx, dy] = joinPush(j, Z, 156, 17);
    assert(dx === 0 && dy === -1, `push from [156,17] is up, got (${dx},${dy})`);
    world.enqueue(id, { t: 'move', dx, dy });
    let t = 0;
    while (p.zone === 'world' && t < 100) { world.step(); t++; }
    assert(String(p.zone).split('#')[0] === 'keepers_terrace', `still in ${p.zone} after ${t} ticks`);
  } },
];
