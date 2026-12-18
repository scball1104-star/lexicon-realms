// BACKLOG 183 (partyfix): a kill counts on the quests of every party member in the foe's zone, alive or dead. XP and loot
// (BACKLOG 200, 201): every LIVING member anywhere in the zone (was within PARTY_SHARE_PX). Solo play is unchanged.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { eventLines } from '../../src/ui/eventlog.js';

const C = buildContent();
const Q = 'vw_snappers_in_the_nets';
const quest = () => ({ [Q]: { state: 'active', counts: [0] } });
const spec = (name, x, party) => ({ name, cls: 'warden', zone: 'valewyn', x, y: 108, level: 3, quests: quest(), ...(party != null ? { party } : {}) });

/** One kill by `by(world)` with `prep(world, heroes)` run first. Returns { ev, heroes }. */
function oneKill(heroes, prep, by = 0) {
  const todo = [];
  const w = createWorld({ seed: 4, content: C, systems: [{ id: 'killer', tick: (world) => { while (todo.length) todo.shift()(world); } }] });
  const ids = heroes.map((h) => w.addPlayer(h));
  w.step();
  const H = ids.map((id) => w.get(id));
  const m = w.get(w.spawnMob({ mob: 'vw_mudsnapper', zone: 'valewyn', x: heroes[by].x + 1, y: 108 }));
  if (prep) prep(H, w);
  todo.push((world) => { m.tagger = H[by].id; world.internals.combat.kill(m, H[by]); });
  const ev = w.step();
  return { w, ev, H, n: H.map((h) => (h.quests[Q] || { counts: [0] }).counts[0]), got: (type) => H.map((h) => ev.filter((e) => e.type === type && e.id === h.id).length) };
}

export const tests = [
  {
    name: 'party kills: far apart in the zone (the two snapper shores are 143 tiles apart) both heroes get quest credit, XP and a loot roll each',
    fn() {
      for (const by of [0, 1]) {
        const r = oneKill([spec('Ann', 300, 1), spec('Bo', 443, 1)], null, by);
        eq(String(r.n), String([1, 1]), `credit, killer ${by}`);
        const line = eventLines(r.ev.find((e) => e.type === 'quest' && e.id === r.H[1 - by].id), { me: r.H[1 - by].id })[0].text;
        assert(line.endsWith(`1/8 (${r.H[by].name}'s kill counts for you)`), line);
        assert(r.got('xp')[1 - by] >= 1, 'XP for the far one (BACKLOG 200)');
        assert(r.got('loot')[1 - by] <= 1, 'at most one loot roll for the far one (BACKLOG 201)');
      }
    },
  },
  {
    name: 'party kills: a dead partner gets quest credit (no XP); one in another zone, outside the party or without the quest does not',
    fn() {
      const dead = oneKill([spec('Ann', 300, 1), spec('Bo', 302, 1)], (H) => { H[1].dead = true; H[1].hp = 0; H[1].respawnAt = 1e9; });
      eq(String(dead.n), String([1, 1]), 'dead beside the foe'); eq(dead.got('xp')[1], 0, 'dead: no XP');
      const away = oneKill([spec('Ann', 300, 1), spec('Bo', 302, 1)], (H) => { H[1].zone = C.start.zone; });
      eq(String(away.n), String([1, 0]), 'another zone');
      const solo = oneKill([spec('Ann', 300), spec('Bo', 302)]);
      eq(String(solo.n), String([1, 0]), 'two strangers'); assert(!solo.ev.some((e) => e.by), 'no partner mark in solo play');
      const none = oneKill([spec('Ann', 300, 1), { ...spec('Bo', 302, 1), quests: {} }]);
      eq(Object.keys(none.H[1].quests).length, 0, 'no quest, nothing added');
    },
  },
  {
    name: 'party kills: a far living partner takes his share of the split (60% each, as side by side), and the last credit makes the quest ready for both',
    fn() {
      const amount = (r) => r.ev.filter((e) => e.type === 'xp' && e.id === r.H[0].id).reduce((s, e) => s + e.amount, 0);
      const alone = oneKill([spec('Ann', 300, 1)]), far = oneKill([spec('Ann', 300, 1), spec('Bo', 443, 1)]);
      const near = oneKill([spec('Ann', 300, 1), spec('Bo', 302, 1)]);
      eq(amount(far), amount(near), 'far splits as near does'); assert(amount(far) < amount(alone), 'a partner cuts the XP (the split table)');
      const last = oneKill([spec('Ann', 300, 1), spec('Bo', 443, 1)], (H) => { for (const h of H) h.quests[Q].counts[0] = 7; });
      eq(last.H.map((h) => h.quests[Q].state).join(), 'ready,ready', 'both ready');
    },
  },
];
