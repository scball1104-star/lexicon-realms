// legdrop lane (2026-12-02, backlog 13), legrate lane (2026-12-03): the random legendary rate, pinned through the world's own
// kill path (src/sim/loot.js rollKill, then src/sim/legend_drops.js onKill, as src/sim/world.js runs them).
// Rule (Scott's q_legdrop_rates, recommended answer by 24 h default 2026-12-03 22:30 ET): BUILDS_2 6.8's rates for normal
// kills only: a normal kill's random gear drop becomes a legendary at 1 in 400 (dropper level 10 to 19), 1 in 300 (20 to 34),
// 1 in 250 (35 to 50), same class-fit pool (item level at most dropper level + 3). World rares (2%) and bosses other than a
// place's last boss (2.5%) keep their rolls. Elites never roll and there is no bad-luck step (held until the bots measure pace).
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createRng } from '../../src/sim/rng.js';
import { rollKill } from '../../src/sim/loot.js';
import { createLegendDrops } from '../../src/sim/legend_drops.js';
import { LEGEND_DROPS } from '../../src/data/legendary_powers.js';

const C = buildContent();
const CLASSES = ['warden', 'wayfinder', 'inkblade', 'mender', 'scribe'];
const BANDS = [[10, 19, 400], [20, 34, 300], [35, 50, 250]];

function kinds(t) { return Array.isArray(t.kind) ? t.kind : [t.kind || 'normal']; }
const isLeg = (d) => C.items[d.item] && C.items[d.item].rarity === 'legendary';
/** The foe lists by kind (only foes with loot; rares and bosses by the roll's own sourceOf). */
function foes() {
  const LD = createLegendDrops({ content: C, rng: createRng(1), state: {}, emit() {} });
  const out = { normal: [], elite: [], weak: [], rare: [], boss: [] };
  for (const [id, t] of Object.entries(C.mobs)) {
    if (!t.loot) continue;
    const s = LD.sourceOf({ template: id });
    if (s) { out[s].push(id); continue; }
    if (t.boss || t.rare || (C.rares || {})[id]) continue;
    if (t.elite || kinds(t).includes('elite')) out.elite.push(id);
    else if (kinds(t).includes('weak')) out.weak.push(id);
    else out.normal.push(id);
  }
  return out;
}
/**
 * Kill foes of the given templates the way the world does, at levels lo..hi (or the template's own, clamped to 10..50), until
 * `stopGear` random gear drops or `n` kills. Counts kills, random gear drops (before the legendary roll) and legendaries.
 */
function sim(seed, ids, { n = 0, stopGear = 0, lo = 0, hi = 0, check = null } = {}) {
  const rng = createRng(seed), pick = createRng(seed + 1);
  const evs = [];
  const LD = createLegendDrops({ content: C, rng, state: {}, emit: (e) => evs.push(e) });
  let gear = 0, legs = 0, kills = 0;
  while ((!n || kills < n) && (!stopGear || gear < stopGear)) {
    const id = ids[pick.int(0, ids.length - 1)];
    const t = C.mobs[id];
    const L = lo ? pick.int(lo, hi) : Array.isArray(t.level) ? Math.max(10, Math.min(50, pick.int(t.level[0], t.level[1]))) : Math.max(10, t.level || 10);
    const p = { kind: 'player', id: 1, cls: CLASSES[kills % 5], level: L };
    const drop = rollKill({ content: C, rng, questNeeds: () => false }, { template: id, level: L }, p);
    if (drop.items.some(isLeg)) legs += 100000;   // rollKill itself never gives one
    const g = drop.items.filter((d) => d.inst && d.item.startsWith('gear_')).length;
    const count = drop.items.length;
    LD.onKill({ template: id, level: L }, p, drop);
    const got = drop.items.filter(isLeg);
    if (check) check({ id, L, p, drop, count, got });
    gear += g; legs += got.length; kills++;
  }
  return { gear, legs, kills, evs };
}

export const tests = [
  {
    name: 'legdrop: the random legendary rule (rares 2%, bosses 2.5%, normal kills 1 in 400 / 300 / 250 gear drops, from level 10, ilvl +3)',
    fn() {
      eq(JSON.stringify(C.rarity.legendary.random), JSON.stringify(LEGEND_DROPS));
      eq(LEGEND_DROPS.fromLevel, 10); eq(LEGEND_DROPS.rare, 0.02); eq(LEGEND_DROPS.boss, 0.025); eq(LEGEND_DROPS.ilvlOver, 3);
      eq(JSON.stringify(LEGEND_DROPS.normal), JSON.stringify(BANDS.map(([, hi, n]) => [hi, 1 / n])), 'the 6.8 bands');
      assert(LEGEND_DROPS.elite == null && LEGEND_DROPS.badLuck == null, 'elites and the bad-luck step are held');
      // the legendary is a separate roll, never a rarity weight that rollGear draws
      for (const src of Object.keys(C.dropRules.bands)) for (const [, r] of C.dropRules.bands[src]) assert(!r.weights.legendary, `${src} band has no legendary weight`);
    },
  },
  {
    name: 'legdrop: normal kills turn about 1 in 400 / 300 / 250 gear drops into a legendary by band (seeded, 20,000 gear drops a band)',
    fn() {
      const F = foes();
      assert(F.normal.length > 20, 'normal foes');
      for (const [lo, hi, n] of BANDS) {
        const r = sim(20261203 + lo, F.normal, { stopGear: 20000, lo, hi, check({ L, p, drop, count, got }) {
          eq(drop.items.length, count, 'the legendary replaces the gear drop, it adds nothing');
          for (const d of got) {
            assert(C.items[d.item].level <= L + LEGEND_DROPS.ilvlOver, `in reach of the foe's level: ${d.item} at ${L}`);
            const cs = C.items[d.item].classes;
            assert(!cs || cs.includes(p.cls), `${d.item} fits ${p.cls}`);
          }
        } });
        const want = r.gear / n;
        assert(r.legs >= want * 0.7 && r.legs <= want * 1.3, `${lo} to ${hi}: about 1 in ${n}: ${r.legs} in ${r.gear} gear drops (want about ${want.toFixed(0)})`);
        assert(r.evs.length === r.legs && r.evs.every((e) => e.type === 'legendary' && e.source === 'normal'), 'a normal legendary event each');
      }
    },
  },
  {
    name: 'legdrop: no normal-kill legendary below level 10, from a grey foe, or without a gear drop',
    fn() {
      const F = foes();
      const always = { ...C, rarity: { ...C.rarity, legendary: { ...C.rarity.legendary, random: { ...LEGEND_DROPS, normal: [[50, 1]] } } } };
      const LD1 = createLegendDrops({ content: always, rng: createRng(3), state: {}, emit() {} });
      const id = F.normal[0];
      const gearDrop = () => ({ items: [{ item: 'gear_sword', qty: 1, inst: { ilvl: 12, rarity: 'magic', affixes: [] } }] });
      const p = { kind: 'player', id: 1, cls: 'warden', level: 12 };
      let d = gearDrop(); LD1.onKill({ template: id, level: 12 }, p, d); assert(isLeg(d.items[0]), 'at chance 1 the gear drop becomes a legendary');
      d = gearDrop(); LD1.onKill({ template: id, level: 9 }, { ...p, level: 9 }, d); assert(!isLeg(d.items[0]), 'never below level 10');
      d = gearDrop(); LD1.onKill({ template: id, level: 12 }, { ...p, level: 18 }, d); assert(!isLeg(d.items[0]), 'never from a grey foe');
      d = { items: [{ item: 'gear_sword', qty: 1 }] }; LD1.onKill({ template: id, level: 12 }, p, d); assert(!isLeg(d.items[0]), 'a piece without an inst is not a random gear drop');
      d = { items: [] }; LD1.onKill({ template: id, level: 12 }, p, d); eq(d.items.length, 0, 'no gear drop, nothing to turn');
      // the real chance: deterministic from one seed
      const seq = (L) => { const out = []; for (let i = 0; i < 3000; i++) { const x = gearDrop(); L.onKill({ template: id, level: 40 }, { ...p, level: 40 }, x); out.push(x.items[0].item); } return out.join(); };
      eq(seq(createLegendDrops({ content: C, rng: createRng(5), state: {}, emit() {} })), seq(createLegendDrops({ content: C, rng: createRng(5), state: {}, emit() {} })), 'deterministic');
    },
  },
  {
    name: 'legdrop: elite and weak kills from level 10 still roll no random legendary (seeded)',
    fn() {
      const F = foes();
      assert(F.elite.length > 3, 'elite foes');
      const b = sim(7, F.elite, { n: 4000 });
      assert(b.gear >= 4000, `an elite always drops gear: ${b.gear}`);
      eq(b.legs, 0, `no legendary from ${b.gear} elite gear drops`);
      // force an always-roll normal rate: elites still never roll
      const always = { ...C, rarity: { ...C.rarity, legendary: { ...C.rarity.legendary, random: { ...LEGEND_DROPS, normal: [[50, 1]] } } } };
      const LD1 = createLegendDrops({ content: always, rng: createRng(9), state: {}, emit() {} });
      for (const id of [...F.elite, ...F.weak]) {
        const d = { items: [{ item: 'gear_sword', qty: 1, inst: { ilvl: 20, rarity: 'rare', affixes: [] } }] };
        LD1.onKill({ template: id, level: 20 }, { kind: 'player', id: 1, cls: 'warden', level: 20 }, d);
        assert(!isLeg(d.items[0]), `${id}: not a normal kill, no normal roll`);
      }
    },
  },
  {
    name: 'legdrop: world rares and lesser bosses from level 10 still roll about their data chance (seeded)',
    fn() {
      const F = foes();
      assert(F.rare.length && F.boss.length, 'rares and bosses');
      const r = sim(11, F.rare, { n: 8000 });
      const rr = r.legs / r.kills;
      assert(rr > 0.014 && rr < 0.026, `rares about 2%: ${r.legs} in ${r.kills}`);
      assert(r.evs.every((e) => e.source === 'rare'), 'rare events');
      const b = sim(12, F.boss, { n: 8000 });
      const br = b.legs / b.kills;
      // a few bosses' pools are empty for some classes at their level, so the rate sits a little under 2.5%
      assert(br > 0.016 && br < 0.031, `bosses about 2.5%: ${b.legs} in ${b.kills}`);
      assert(b.evs.every((e) => e.source === 'boss'), 'boss events');
    },
  },
];
