// BACKLOG 200 (partyxp) and 201 (partyloot): a kill's XP and loot roll reach every LIVING member of the tagger's party
// anywhere in the foe's zone (was within PARTY_SHARE_PX, 40 tiles). The split table (2 = 60% each, 3 = 45%, 4 = 35%),
// per-hero level and xpRate are unchanged. A dead member gets neither; another zone gets neither. One kill gives each
// hero one XP grant and at most one loot roll. Quest credit (questShare) is unchanged: alive or dead, whole zone.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { PARTY_SHARE_PX } from '../../src/sim/constants.js';

const C = buildContent();
const spec = (name, x, party, extra = {}) => ({ name, cls: 'warden', zone: 'valewyn', x, y: 108, level: 3, ...(party != null ? { party } : {}), ...extra });

/** One kill of a mob by hero `by` beside it, after prep(H). Returns per-hero kill XP sums, loot event counts, events. */
function oneKill(heroes, prep, { by = 0, mob = 'vw_mudsnapper', seed = 4 } = {}) {
  const todo = [];
  const w = createWorld({ seed, content: C, systems: [{ id: 'killer', tick: (world) => { while (todo.length) todo.shift()(world); } }] });
  const H = heroes.map((h) => w.get(w.addPlayer(h)));
  w.step();
  const m = w.get(w.spawnMob({ mob, zone: 'valewyn', x: heroes[by].x + 1, y: 108 }));
  if (prep) prep(H, w, m);
  todo.push((world) => { m.tagger = H[by].id; world.internals.combat.kill(m, H[by]); });
  const ev = w.step();
  const xp = H.map((h) => ev.filter((e) => e.type === 'xp' && e.id === h.id && e.source === 'kill').reduce((s, e) => s + e.amount, 0));
  const xpN = H.map((h) => ev.filter((e) => e.type === 'xp' && e.id === h.id && e.source === 'kill').length);
  const loot = H.map((h) => ev.filter((e) => e.type === 'loot' && e.id === h.id).length);
  return { w, ev, H, xp, xpN, loot, m };
}

export const tests = [
  {
    name: 'partyxp: a living partner far off in the zone (100 tiles, past the old 40) gets kill XP; dead, other zone and strangers do not',
    fn() {
      const r = oneKill([spec('Ann', 300, 1), spec('Bo', 400, 1), spec('Cy', 302, 1), spec('Di', 302, 1), spec('Ed', 302)],
        (H) => { H[2].dead = true; H[2].hp = 0; H[2].respawnAt = 1e9; H[3].zone = C.start.zone; });
      assert((400 - 300) * 16 > PARTY_SHARE_PX, 'Bo is past the old share range');
      assert(r.xp[0] > 0 && r.xp[1] > 0, `Ann and far Bo get XP (${r.xp})`);
      eq(r.xp[2], 0, 'dead Cy: no XP (a corpse does not level)');
      eq(r.xp[3], 0, 'Di in another zone: none');
      eq(r.xp[4], 0, 'stranger Ed: none');
      eq(String(r.xpN.slice(0, 2)), '1,1', 'one grant each');
      assert(r.ev.some((e) => e.type === 'xp' && e.id === r.H[1].id && e.party === true), "the far one's XP is marked party");
    },
  },
  {
    name: 'partyxp: the split table is unchanged (alone 100%, 2 = 60%, 3 = 45%, 4 = 35% each) and counts only the living in the zone',
    fn() {
      const xpOf = (n, prep) => oneKill(Array.from({ length: n }, (_, i) => spec(`H${i}`, 300 + i * 40, 1)), prep).xp[0];
      const alone = xpOf(1);
      for (const [n, cut] of [[2, 0.6], [3, 0.45], [4, 0.35]]) assert(Math.abs(xpOf(n) - alone * cut) <= 1, `${n} in the party: ${xpOf(n)} is ${cut} of ${alone}`);   // within 1: `alone` is already rounded after xpRate (peyfix)
      eq(xpOf(2, (H) => { H[1].dead = true; H[1].hp = 0; H[1].respawnAt = 1e9; }), alone, 'a dead partner does not cut the XP');
      eq(xpOf(2, (H) => { H[1].zone = C.start.zone; }), alone, 'a partner in another zone does not cut the XP');
    },
  },
  {
    name: 'partyloot: a living partner far off in the zone gets his own loot roll (a quest drop he needs too); dead or other zone gets none; never two rolls',
    fn() {
      const mobId = Object.keys(C.mobs).find((id) => ((C.mobs[id].loot || {}).table || []).some((t) => t.item === 'shrine_bell_shard' && t.chance >= 1));
      const q = Object.values(C.quests).find((x) => x.objectives.some((o) => o.kind === 'collect' && o.item === 'shrine_bell_shard'));
      const quests = () => ({ [q.id]: { state: 'active', counts: q.objectives.map(() => 0), at: 0 } });
      const r = oneKill([spec('Ann', 300, 1, { quests: quests() }), spec('Bo', 420, 1, { quests: quests() }), spec('Cy', 302, 1, { quests: quests() }), spec('Di', 302, 1, { quests: quests() })],
        (H) => { H[2].dead = true; H[2].hp = 0; H[2].respawnAt = 1e9; H[3].zone = C.start.zone; }, { mob: mobId });
      const has = (h) => (h.qbag || []).concat(h.bag || []).some((x) => x && x.item === 'shrine_bell_shard');
      assert(has(r.H[0]) && has(r.H[1]), 'Ann and far Bo each roll the shards they need');
      assert(!has(r.H[2]) && !has(r.H[3]), 'dead Cy and Di away get none');
      eq(String(r.loot), '1,1,0,0', 'one loot event each for the living in the zone, none otherwise');
    },
  },
  {
    name: 'partyloot: many kills, a four-hero party spread over the zone: each kill gives each living hero at most one roll and one XP grant',
    fn() {
      for (let k = 0; k < 6; k++) {
        const r = oneKill([spec('A', 300, 1), spec('B', 360, 1), spec('C', 420, 1), spec('D', 480, 1)], null, { by: k % 4, seed: 10 + k });
        assert(r.loot.every((n) => n <= 1), `rolls ${r.loot}`);
        eq(String(r.xpN), '1,1,1,1', 'one XP grant each');
      }
    },
  },
];
