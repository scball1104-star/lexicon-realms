// The training range's area and buff numbers (BACKLOG 198, src/sim/range.js): each skill's reach as the words say it,
// the foes each use reached, main target against the rest, and what each buff or aura was up for and added. Every number
// here is checked against the real sim: a shape against real casts at a packed group, a buff's "added" and "saved" against
// the same fight without it.
import { assert, eq, near } from './_fixtures.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createRange } from '../../src/sim/range.js';
import { TICK_HZ, SUB } from '../../src/sim/constants.js';

const content = buildContent();
const CLASSES = Object.keys(content.classes);
const PACK = { kind: 'pack', count: 5, layout: 'cluster' };
/** Middle rolls and no misses, as the range's before and after does. */
const calm = (R) => { const rng = R.world.internals.rng; rng.next = () => 0.5; rng.fork = () => ({ next: () => 0.999999, state: 0 }); return R; };
const settle = (R) => { for (let i = 0; i < 200 && (R.hero.cast || R.world.tick + 1 < R.hero.gcdUntil); i++) R.step(); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** Is a foe (layout px) inside a ring (range.js meter().rings)? The engine's own test, written from the ring's numbers. */
function inside(r, f) {
  const d = Math.hypot(f.x - r.x, f.y - r.y);
  if (r.shape === 'circle') return d <= r.radius + 1e-6;
  if (r.shape === 'cone') return d > 0 && d <= r.radius + 1e-6 && ((f.x - r.x) * r.dx + (f.y - r.y) * r.dy) / d >= Math.cos((r.angle / 2) * Math.PI / 180) - 1e-6;
  return null;
}

export const tests = [
  {
    name: 'rangearea: every circle and cone skill hits exactly the packed foes inside the shape its words give',
    fn() {
      let tried = 0;
      for (const cls of CLASSES) for (const spot of [24, 64]) {
        const probe = createRange({ content, cls, targets: { ...PACK, distance: spot } });
        for (const id of probe.skills()) {
          const shape = probe.areaOf(id).find((a) => a.shape === 'circle' || a.shape === 'cone');
          if (!shape) continue;
          const R = calm(createRange({ content, cls, targets: { ...PACK, distance: spot } }));
          if (R.hero.res) R.hero.res.cur = R.hero.res.max;
          if (!R.cast(id).ok) continue;
          R.run(4);
          const m = R.meter(), ring = m.rings.find((g) => g.skill === id);
          assert(ring, `${id}: a cast of an area skill leaves a ring`);
          eq(ring.radius, shape.radius, `${id}: ring and words agree on the radius`);
          if (!ring.hurts) continue;
          const place = R.layout(), want = place.foes.map((f, i) => (inside(ring, f) ? R.targets[i] : null)).filter((x) => x != null);
          const use = R.use(ring.use), got = use.foes.map((f) => f.id).sort((a, b) => a - b);
          const cap = shape.max || 99;
          eq(got.length, Math.min(cap, want.length), `${cls} ${id} at ${spot} px: foes hit vs foes in its ${shape.shape} of ${shape.radius} px`);
          for (const x of got) assert(want.includes(x), `${cls} ${id}: hit a foe outside its shape`);
          eq(ring.hit, got.length, `${id}: the ring counts the foes it hit`);
          tried++;
        }
      }
      assert(tried >= 8, `area skills tried: ${tried}`);
    },
  },
  {
    name: 'rangearea: Storm Quiver jumps to one more foe within its 3 tiles, and the jump is all its added damage',
    fn() {
      const R = calm(createRange({ content, cls: 'wayfinder', targets: { ...PACK, distance: 112 } }));
      assert(R.cast('wayfinder_storm_quiver').ok, 'storm on');
      settle(R);
      const jump = R.areaOf('wayfinder_quick_shot').find((a) => a.shape === 'jump');
      assert(jump && jump.count === 1 && jump.radius === 48 && jump.pct === 0.5, `quick shot jumps: ${JSON.stringify(jump)}`);
      for (let i = 0; i < 4; i++) { if (R.hero.res) R.hero.res.cur = R.hero.res.max; R.cast('wayfinder_quick_shot'); R.run(2); }
      const m = R.meter(), qs = m.skills.find((s) => s.id === 'wayfinder_quick_shot'), place = R.layout();
      const hits = R.hits({ skill: 'wayfinder_quick_shot' }), extra = hits.filter((h) => h.extra);
      assert(extra.length >= 4, `jumps seen: ${extra.length}`);
      for (const h of extra) { const f = place.foes[R.targets.indexOf(h.dst)]; assert(dist(f, place.foes[0]) <= 48, 'a jump stays within 3 tiles of the shot foe'); }
      eq(qs.mostFoes, 2, 'quick shot: the foe and one jump');
      near(qs.onOthers, extra.reduce((s, h) => s + h.dealt, 0), 1e-6, 'others is the jumps');
      const storm = m.buffs.find((b) => b.id === 'wayfinder_storm_quiver');
      near(storm.upOnYou, 1, 0.05, 'a toggle stays up');
      assert(storm.added >= qs.onOthers - 1e-6, 'every jump is Storm Quiver\'s');
    },
  },
  {
    name: 'rangearea: main plus others is each skill\'s total; one dummy has no others; uses and foes add up',
    fn() {
      for (const cls of CLASSES) {
        const one = createRange({ content, cls, build: content.builds2.classes[cls].builds[0].id });
        one.fight(15, one.skills());
        for (const s of one.meter().skills) { near(s.onMain + s.onOthers, s.total, 1e-6, `${cls} ${s.id}: main + others`); eq(s.onOthers, 0, `${cls} ${s.id}: one dummy, no others`); assert(s.mostFoes <= 1, `${cls} ${s.id}: one foe`); }
        const R = createRange({ content, cls, build: content.builds2.classes[cls].builds[0].id, targets: PACK });
        R.fight(15, R.skills());
        const m = R.meter();
        near(m.skills.reduce((x, s) => x + s.onMain + s.onOthers, 0), m.total, 1e-6, `${cls}: every point is on a main target or another`);
        for (const s of m.skills) { assert(s.mostFoes <= 5, `${cls} ${s.id}: at most the pack`); if (s.uses) assert(s.foesPerUse >= 1 && s.foesPerUse <= s.mostFoes + 1e-9, `${cls} ${s.id}: foes a use ${s.foesPerUse}`); }
      }
    },
  },
  {
    name: 'rangearea: Blessing of Flame added exactly what the same fight without it lacks, and was up all fight',
    fn() {
      const go = (bless) => {
        const R = calm(createRange({ content, cls: 'mender', targets: { kind: 'single', distance: 112 } }));
        R.cast(bless); settle(R);
        for (let i = 0; i < 6; i++) { if (R.hero.res) R.hero.res.cur = R.hero.res.max; R.cast('mender_kindle'); R.run(3); }
        return R.meter();
      };
      const on = go('mender_blessing_flame'), off = go('mender_blessing_stone');      // the same button, the same time, no damage bonus
      const b = on.buffs.find((x) => x.id === 'mender_blessing');
      assert(b && on.total > off.total, 'the blessing adds');
      near(b.added, on.total - off.total, on.hits * 1 + 1, 'added = with it - without it (rounding at most 1 a hit)');
      near(b.share, (on.total - off.total) / on.total, 0.005, 'share of the whole');
      near(b.upOnYou, 1, 0.02, 'ten minutes long: up all fight');
      eq(off.buffs.find((x) => x.id === 'mender_blessing').added, 0, 'Blessing of Stone adds no damage');
    },
  },
  {
    name: 'rangearea: Blessing of Stone saved what the same hits cost without it',
    fn() {
      const go = (bless) => {
        const R = calm(createRange({ content, cls: 'mender', targets: { kind: 'single', distance: 24, hitBack: true } }));
        R.cast(bless); settle(R); R.run(12);
        return R.meter();
      };
      const stone = go('mender_blessing_stone'), flame = go('mender_blessing_flame');
      const b = stone.buffs.find((x) => x.id === 'mender_blessing');
      assert(stone.taken.hits > 3 && stone.taken.hits === flame.taken.hits, `same hits: ${stone.taken.hits} ${flame.taken.hits}`);
      const real = flame.taken.total + flame.taken.absorbed - stone.taken.total - stone.taken.absorbed;
      assert(real > 0, 'armor helps');
      near(b.saved, real, stone.taken.hits * 1 + 1, 'saved = taken without it - taken with it');
    },
  },
  {
    name: 'rangearea: a stacking buff shows its stacks; a foe debuff shows its time on the foes',
    fn() {
      let stacked = null, onFoes = null;
      for (const cls of CLASSES) {
        const R = createRange({ content, cls, build: content.builds2.classes[cls].builds[0].id, targets: PACK });
        R.fight(30, R.skills());
        for (const b of R.meter().buffs) {
          assert(b.upOnYou >= 0 && b.upOnYou <= 1 && b.upOnFoes >= 0 && b.upOnFoes <= 1, `${b.id}: uptime is a share`);
          assert(b.added >= 0 && b.saved >= 0, `${b.id}: never negative`);
          if (b.mostStacks > 1) stacked = stacked || b;
          if (b.upOnFoes > 0) onFoes = onFoes || b;
        }
      }
      assert(stacked && stacked.stacks >= 1 && stacked.stacks <= stacked.mostStacks, `a stacking buff: ${JSON.stringify(stacked)}`);
      assert(onFoes, 'a debuff of hers on the foes');
    },
  },
  {
    name: 'rangearea: Boss and 4 stands a boss in front with four plain dummies packed round it',
    fn() {
      const R = createRange({ content, cls: 'warden', targets: { kind: 'boss', adds: 4, layout: 'cluster' } });
      eq(R.targets.length, 5, 'five targets');
      const ms = R.targets.map((id) => R.world.get(id));
      assert(ms[0].mob.boss && ms.slice(1).every((m) => !m.mob.boss), 'the first is the boss');
      eq(R.hero.target, R.targets[0], 'she aims at the boss');
      const p = R.layout();
      for (const f of p.foes.slice(1)) assert(dist(f, p.foes[0]) <= 24, 'packed within a tile and a half');
      R.fight(10, ['warden_sweeping_blow', 'warden_strike']);
      const sw = R.meter().skills.find((s) => s.id === 'warden_sweeping_blow');
      assert(sw && sw.mostFoes >= 3 && sw.onOthers > 0, `Sweeping Blow reaches the adds: ${JSON.stringify(sw)}`);
      // the old targets are unchanged
      const line = createRange({ content, cls: 'warden', targets: { kind: 'pack', count: 3 } }).layout();
      eq(JSON.stringify(line.foes.map((f) => [f.x, f.y])), JSON.stringify([[24, 0], [24, 18], [24, -18]]), 'a plain pack is still a row');
    },
  },
  {
    name: 'rangearea: a cast counts as one use however long it lasts; a placed zone adds to the cast that made it',
    fn() {
      const R = calm(createRange({ content, cls: 'scribe', targets: { ...PACK, distance: 64 } }));
      const t = R.world.get(R.targets[0]);
      assert(R.cast('scribe_scatter_letters', { at: { x: t.x / SUB, y: t.y / SUB } }).ok, 'scatter letters');
      R.run(8);
      const s = R.meter().skills.find((x) => x.id === 'scribe_scatter_letters');
      assert(s && s.casts === 1 && s.uses === 1, `one cast, one use: ${JSON.stringify(s && [s.casts, s.uses])}`);
      assert(s.mostFoes >= 2, `the zone reached more than one: ${s.mostFoes}`);
      eq(R.areaOf('scribe_scatter_letters')[0].shape, 'zone', 'a zone');
      for (const h of R.hits({ skill: 'scribe_scatter_letters' })) eq(h.use, R.hits({ skill: 'scribe_scatter_letters' })[0].use, 'all its hits are the one use');
      eq(R.meter({}).seconds > 0, true, 'timed');
      assert(TICK_HZ > 0);
    },
  },
];
