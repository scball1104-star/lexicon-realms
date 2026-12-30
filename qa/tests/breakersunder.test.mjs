// Backlog 173 (breakersunder): the Warden's Breaker Iron Sunder says "15% less armor for 8 s". The aura's mod must reach
// the armor cut in src/sim/combat.js (armorOf reads the armorMul .mul), so a Sundered foe takes more from the same blow.
// Also the Tollhall set 4-piece main-stat bonuses (src/data/raid_endmarket_tollhall.js, "Stamina +4%" and the like) are
// `mul` mods on a main stat, which src/sim/stats.js recalcPlayer must apply.
import { assert, eq } from './_helpers.mjs';
import { duelWorld, addMob, castNow, stepN, fixtureContent, fixtureMobs, near } from '../sim/_fixtures.mjs';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { BUILDS2, PICK_LEVELS } from '../../src/data/builds2.js';

const CONTENT = buildContent();

// No foe in the shipped content carries armor today (src/sim/stats.js gives a foe only its template's fixed `armor`, and no
// template sets one), so the test foe is a level 30 brute given armor of its own.
const PLATED = { plated_30: { id: 'plated_30', name: 'Test Plated 30', level: 30, armor: 1500, sprite: 'briar_wolf', faction: 'hostile', family: 'brute', wander: 0 } };
function breaker() {
  const d = duelWorld({ cls: 'warden', level: 30, x: 10, y: 15, learnAll: true, builds2: true, extra: { mobs: { ...fixtureMobs(), ...PLATED } } });
  d.p.build.firstKill = true;
  const b = BUILDS2.warden.builds[0];
  for (const lv of PICK_LEVELS) if (lv <= 25 && b.picks[lv]) d.C.b2.pick(d.p, { level: lv, ability: b.picks[lv] });
  assert(d.C.b2.pick(d.p, { level: 30, ability: 'warden_breaker_iron' }), 'Breaker Iron picked');
  d.p.res.cur = d.p.res.max;
  return d;
}
// the same physical blow, no crit, no hit table: what is left after the armor cut
const blow = (d, foe) => d.C.combat.dealDamage(d.p, foe, 1000, { ability: 'test_blow', school: 'physical', canCrit: false }).amount;

export const tests = [
  {
    name: 'breakersunder: a lone Strike Sunders the foe, its armor counts 15% less, and the same blow then deals more',
    fn() {
      const d = breaker();
      const foe = addMob(d.world, 'plated_30', 11, 15);
      foe.hp = foe.hpMax = 1e9;
      const arm = foe.stats.armor;
      assert(arm > 0, `the test foe has armor (${arm})`);
      const before = blow(d, foe);
      d.p.target = foe.id;
      castNow(d.world, d.pid, 'warden_strike', foe.id);
      stepN(d.world, 8);
      assert(foe.auras.some((a) => a.id === 'warden_breaker_sunder'), 'a lone Strike Sunders');
      near(d.C.stats.mod(foe, 'armorMul').mul, 0.85, 1e-9, 'Sunder: armor -15%');
      const after = blow(d, foe);
      const PA = d.C.content.progression.combat.armor;
      const cut = (a) => Math.min(PA.cap, a / (a + PA.perLevel * d.p.level + PA.flat));
      // every other step of the blow is the same both times, so the ratio is the armor rule's alone
      near(after / before, (1 - cut(arm * 0.85)) / (1 - cut(arm)), 0.01, 'Sundered / unsundered blow matches the armor rule at 85% armor');
      assert(after > before, `Sundered blow ${after} should beat unsundered ${before}`);
    },
  },
  {
    name: 'breakersunder: the Tollhall 4-piece main-stat bonuses (Stamina, Spirit, Agility +4%) raise that stat by 4%',
    fn() {
      const cases = [['warden', 'set_tollward', 'sta'], ['mender', 'set_last_bell', 'spi'], ['wayfinder', 'set_far_drove', 'agi'], ['inkblade', 'set_unsold', 'agi']];
      for (const [cls, sid, k] of cases) {
        const set = CONTENT.sets[sid];
        assert(set && set.bonus[4].mods[0].stat === k && set.bonus[4].mods[0].mul === 1.04, `${sid} 4-piece is ${k} x1.04`);
        // the same four pieces worn with the set as it is, and with its 4-piece line taken out
        const statWith = (sets) => {
          const content = { ...fixtureContent({ builds2: true, items: CONTENT.items }), classGear: CONTENT.classGear, armorTypes: CONTENT.armorTypes, sets, affixes: CONTENT.affixes || {} };
          const world = createWorld({ seed: 4, content });
          const p = world.get(world.addPlayer({ name: 'Tester', cls, zone: 'arena', x: 10, y: 15, level: 50, gearMode: 'design' }));
          const C = world.internals;
          p.gearMode = null;
          p.equip = {};
          for (const slot of ['head', 'chest', 'legs', 'hands']) { const id = set.pieces[slot][0]; p.equip[slot] = { item: id, inst: { ilvl: CONTENT.items[id].level, rarity: 'set', affixes: [] } }; }
          C.data.forget(p.id);
          C.stats.recalc(p);
          eq(p.sets && p.sets[sid], 4, `${sid}: four pieces worn`);
          return p.stats[k];
        };
        const withBonus = statWith(CONTENT.sets);
        const without = statWith({ ...CONTENT.sets, [sid]: { ...set, bonus: { 2: set.bonus[2], 5: set.bonus[5] } } });
        assert(without > 0, `${sid}: ${k} ${without}`);
        near(withBonus, without * 1.04, 1, `${sid} 4 pieces: ${k} ${without} +4%`);
      }
    },
  },
];
