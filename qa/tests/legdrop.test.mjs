// legdrop lane (2026-12-02, backlog 13): the random legendary rate as built, pinned through the world's own kill path
// (src/sim/loot.js rollKill, then src/sim/legend_drops.js onKill, as src/sim/world.js runs them).
// Built: only world rares (2%) and bosses other than a place's last boss (2.5%) roll, from the dropper's level 10. Normal and
// elite kills roll none. BUILDS_2 6.8's legendary column (1 in 400 / 300 / 250 gear drops, elites 1 in 40) is NOT built;
// that is an open question for Scott (D:\LQOnline\roadmap\done\legdrop.md). If he picks the 6.8 column, change this test.
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createRng } from '../../src/sim/rng.js';
import { rollKill } from '../../src/sim/loot.js';
import { createLegendDrops } from '../../src/sim/legend_drops.js';
import { LEGEND_DROPS } from '../../src/data/legendary_powers.js';

const C = buildContent();
const CLASSES = ['warden', 'wayfinder', 'inkblade', 'mender', 'scribe'];

function kinds(t) { return Array.isArray(t.kind) ? t.kind : [t.kind || 'normal']; }
/** Kill `n` foes of the given templates at levels 10 to 50 the way the world does; count gear drops and random legendaries. */
function sim(seed, ids, n) {
  const rng = createRng(seed), pick = createRng(seed + 1);
  const LD = createLegendDrops({ content: C, rng, state: {}, emit() {} });
  let gear = 0, legs = 0, kills = 0;
  for (let i = 0; i < n; i++) {
    const id = ids[pick.int(0, ids.length - 1)];
    const t = C.mobs[id];
    const L = Array.isArray(t.level) ? Math.max(10, Math.min(50, pick.int(t.level[0], t.level[1]))) : Math.max(10, t.level || 10);
    const p = { kind: 'player', id: 1, cls: CLASSES[i % 5], level: L };
    const drop = rollKill({ content: C, rng, questNeeds: () => false }, { template: id, level: L }, p);
    const before = drop.items.length;
    gear += drop.items.filter((d) => d.inst && C.items[d.item] && C.items[d.item].rarity !== 'legendary').length;
    if (drop.items.some((d) => C.items[d.item] && C.items[d.item].rarity === 'legendary')) legs += 1000;   // a normal roll never gives one
    LD.onKill({ template: id, level: L }, p, drop);
    legs += drop.items.length - before;
    kills++;
  }
  return { gear, legs, kills };
}

export const tests = [
  {
    name: 'legdrop: the random legendary rule is the built one (rares 2%, bosses 2.5%, from level 10, ilvl +3)',
    fn() {
      eq(JSON.stringify(C.rarity.legendary.random), JSON.stringify(LEGEND_DROPS));
      eq(LEGEND_DROPS.fromLevel, 10); eq(LEGEND_DROPS.rare, 0.02); eq(LEGEND_DROPS.boss, 0.025); eq(LEGEND_DROPS.ilvlOver, 3);
      // no drop band gives a legendary weight to rollGear (BUILDS_2 6.8's legendary column is not built)
      for (const src of Object.keys(C.dropRules.bands)) for (const [, r] of C.dropRules.bands[src]) assert(!r.weights.legendary, `${src} band has no legendary weight`);
    },
  },
  {
    name: 'legdrop: normal and elite kills from level 10 roll no random legendary (seeded, 2,000+ gear drops)',
    fn() {
      const LD = createLegendDrops({ content: C, rng: createRng(1), state: {}, emit() {} });
      const normal = [], elite = [];
      for (const [id, t] of Object.entries(C.mobs)) {
        if (!t.loot || LD.sourceOf({ template: id })) continue;
        if (t.elite || kinds(t).includes('elite')) elite.push(id);
        else if (!kinds(t).includes('weak')) normal.push(id);
      }
      assert(normal.length > 20 && elite.length > 3, 'foes of both kinds');
      const a = sim(20261202, normal, 30000);
      assert(a.gear >= 2000, `enough gear drops: ${a.gear}`);
      eq(a.legs, 0, `no legendary from ${a.gear} normal gear drops`);
      const b = sim(7, elite, 3000);
      assert(b.gear >= 3000, `an elite always drops gear: ${b.gear}`);
      eq(b.legs, 0, 'no legendary from elites');
    },
  },
  {
    name: 'legdrop: world rares and lesser bosses from level 10 roll about their data chance (seeded)',
    fn() {
      const LD = createLegendDrops({ content: C, rng: createRng(1), state: {}, emit() {} });
      const rares = [], bosses = [];
      for (const [id, t] of Object.entries(C.mobs)) {
        const s = t.loot ? LD.sourceOf({ template: id }) : null;
        if (s === 'rare') rares.push(id); else if (s === 'boss') bosses.push(id);
      }
      assert(rares.length && bosses.length, 'rares and bosses');
      const r = sim(11, rares, 8000);
      const rr = r.legs / r.kills;
      assert(rr > 0.014 && rr < 0.026, `rares about 2%: ${r.legs} in ${r.kills}`);
      const b = sim(12, bosses, 8000);
      const br = b.legs / b.kills;
      // a few bosses' pools are empty for some classes at their level, so the rate sits a little under 2.5%
      assert(br > 0.016 && br < 0.031, `bosses about 2.5%: ${b.legs} in ${b.kills}`);
    },
  },
];
