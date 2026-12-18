// The training range (src/sim/range.js, BACKLOG 166): sealed, true to the engine, deterministic.
import fs from 'node:fs';
import { assert, eq, near, duelWorld, addMob } from './_fixtures.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createRange, compareTalent, recompute, LINE_KINDS } from '../../src/sim/range.js';
import { hashString } from '../../src/sim/index.js';

const content = buildContent();
const CLASSES = Object.keys(content.classes);
const make = (cls, extra = {}) => createRange({ content, cls, ...extra });
const buildOf = (cls, i = 0) => content.builds2.classes[cls].builds[i].id;
/** Use every skill in turn for `secs`. */
function everything(R, secs) {
  const sk = R.skills();
  let k = 0;
  return R.fight(secs, () => { for (let j = 0; j < sk.length; j++) { const s = sk[k++ % sk.length]; if (R.canUse(s)) return s; } return null; });
}
function checkHits(hits, what) {
  for (const h of hits) {
    near(recompute(h.lines), h.dealt, 1e-6, `${what} ${h.skill}: lines vs hit`);
    eq(h.health + h.absorbed, h.dealt, `${what} ${h.skill}: health + absorbed`);
    eq(h.unattributed, 0, `${what} ${h.skill}: ${JSON.stringify(h.lines)}`);
    for (const l of h.lines) { assert(LINE_KINDS.includes(l.kind), l.kind); assert(l.kind === 'rounding' || (l.source && l.source.name), `${h.skill}: ${l.name} has no source`); }
    near(h.lines.filter((l) => l.kind === 'rounding').reduce((s, l) => s + Math.abs(l.value), 0), 0, 1, 'rounding is under one point');
  }
}
const pause = (R) => { for (let i = 0; i < 80 && (R.hero.cast || R.world.tick + 1 < R.hero.gcdUntil); i++) R.step(); };

export const tests = [
  {
    name: 'range: every class and named build: the lines recompute to the hits, every line has a source, the parts sum to the total',
    fn() {
      for (const cls of CLASSES) for (let i = 0; i < 3; i++) {
        const R = make(cls, { build: buildOf(cls, i), targets: { kind: i === 1 ? 'boss' : 'pack', traits: i === 2 ? ['armored'] : [] }, seed: 11 + i });
        const ev = everything(R, 30), m = R.meter(), hits = R.hits();
        assert(hits.length > 20, `${cls}: only ${hits.length} hits`);
        checkHits(hits, `${cls} ${i}`);
        eq(m.skills.reduce((s, x) => s + x.total, 0), m.total, `${cls} skills sum`);
        eq(m.targets.reduce((s, x) => s + x.damageTaken, 0), m.total, `${cls} targets sum`);
        eq(m.trend.reduce((s, x) => s + x.damage, 0), m.total, `${cls} trend sum`);
        // the meter against the engine's own events, not against the ledger
        const seen = ev.filter((e) => e.type === 'damage' && R.targets.includes(e.dst)).reduce((s, e) => s + e.amount + e.absorbed, 0);
        eq(seen, m.total, `${cls} events`);
      }
    },
  },
  {
    name: 'range: every skill of every class is known and no passive pick is on until it is chosen; max level, all the points',
    fn() {
      for (const cls of CLASSES) {
        const R = make(cls);
        eq(R.level, content.progression.maxLevel);
        eq(R.points().free, R.level, `${cls} points`);
        for (const a of Object.values(content.builds2.abilities)) if (a.cls === cls) eq(R.hero.known.includes(a.id), typeof a.passive !== 'object', a.id);
        const p = content.builds2.skillPicks[cls].find((x) => x.options.every((id) => R.passivePicks().includes(id)));
        if (p) { eq(R.setPassives(p.options).reason, 'pick'); eq(R.setPassives([p.options[0]]).ok, true); }
      }
    },
  },
  {
    name: 'range: a hit worked out by hand (Kindle, level 50, standard kit, no talents)',
    fn() {
      const R = make('mender');
      R.cast('mender_kindle'); R.run(4);
      const h = R.hits({ skill: 'mender_kindle' })[0], c = content.classes.mender;
      const sp = c.spPerInt * (Math.floor(c.base.int + c.perLevel.int * 49) + Math.floor(content.progression.gear.statPerLevel * 50));
      const other = h.lines.filter((l) => l.kind === 'multiplied' || l.kind === 'crit').reduce((v, l) => v * l.value, 1);
      near(h.exact, (8 + 4.2 * 50 + 0.7 * sp) * other, 1e-6, 'base + 0.7 x spell power');
      near(h.lines.filter((l) => l.kind === 'flat').reduce((s, l) => s + l.value, 0), 0.7 * sp, 1e-9, 'spell power lines');
    },
  },
  {
    name: 'range: a damage over time, its talents one by one',
    fn() {
      const R = make('mender', { build: 'lamplighter' });
      R.cast('mender_brand'); R.run(8);
      const ticks = R.hits({ skill: 'mender_brand' });
      assert(ticks.length >= 3 && ticks.every((h) => h.periodic), 'ticks');
      assert(ticks[0].lines.some((l) => l.source && l.source.name === 'Searing Name' && l.op === 'mul' && l.value > 1), JSON.stringify(ticks[0].lines));
      const row = R.meter().skills.find((s) => s.id === 'mender_brand');
      eq(row.overTime, row.total);
      checkHits(ticks, 'brand');
    },
  },
  {
    name: 'range: a stacking buff compounds, and the line says how many stacks',
    fn() {
      const R = make('warden', { ranks: { b2_warden_oathblade_momentum: 1 }, force: true, targets: { kind: 'boss' } });
      R.run(0.1);
      for (let i = 0; i < 5; i++) { pause(R); R.hero.res.cur = 100; R.cast('warden_strike'); }
      const l = R.hits({ skill: 'warden_strike' }).flatMap((h) => h.lines).filter((x) => x.source && x.source.id === 'b2_momentum');
      assert(l.some((x) => x.stacks > 1), `no stacked line: ${JSON.stringify(l)}`);
      for (const x of l) near(x.value, 1.02 ** (x.stacks || 1), 1e-9, 'compounds');
    },
  },
  {
    name: 'range: summons: damage, uptime, time left; placed things are kept apart',
    fn() {
      const R = make('mender', { build: 'lamplighter' });
      R.cast('mender_kindred_light'); R.run(12);
      const s = R.meter().summons.find((x) => x.id === 'mender_kindred_light');
      assert(s && s.kind === 'summon' && s.total > 0 && s.hits > 0, JSON.stringify(s));
      const o = R.world.state.ents.find((e) => e.kind === 'object' && e.owner === R.hero.id);
      // Kindred Light stays (stayall, 2026-12-17 night): no end, so no time left (the meter says null; a timed summon below)
      eq(o.obj.until, null, 'it stays'); eq(s.remaining, null, 'no time left'); eq(s.duration ?? undefined, o.obj.def.duration);
      assert(s.uptime > 0.8 && s.uptime <= 1 && s.out === 1, `uptime ${s.uptime}`);
      const hits = R.hits({ summon: 'mender_kindred_light' });
      eq(hits.reduce((v, h) => v + h.dealt, 0), s.total);
      checkHits(hits, 'kindred light');
      eq(R.meter().skills.find((x) => x.id === 'mender_kindred_light').total, s.total, 'the skill row carries its summon');
      const T = make('wayfinder');
      T.cast('wayfinder_briar_trap'); T.run(4);
      eq(T.meter().summons[0].kind, 'placed');
      const I = make('inkblade', { build: 'night_letter' });
      I.cast('inkblade_mirrorshade'); I.fight(8, ['inkblade_nick']);
      assert(I.hits({ summon: 'inkblade_mirrorshade' }).some((h) => h.lines.some((l) => l.name === 'Copied hit')), 'the ink double copies');
      checkHits(I.hits(), 'mirrorshade');
    },
  },
  {
    name: 'range: what cannot be named is shown as unattributed, and the lines still add up',
    fn() {
      const R = make('scribe');
      R.world.internals.scripts.damageMul = () => 1.5;
      R.cast('scribe_inkbolt'); R.run(4);
      const h = R.hits()[0], l = h.lines.filter((x) => x.kind === 'unattributed');
      eq(l.length, 1); near(l[0].value, 1.5, 1e-9); eq(h.unattributed, 1);
      near(recompute(h.lines), h.dealt, 1e-6);
      // a number no skill made
      const R2 = make('scribe');
      R2.world.internals.combat.dealDamage(R2.hero, R2.world.get(R2.targets[0]), 123, { ability: 'mystery', school: 'ink', canCrit: false });
      eq(R2.hits()[0].lines[0].kind, 'unattributed'); eq(R2.hits()[0].lines[0].value, 123);
    },
  },
  {
    name: 'range: gear is named: worn items, legendary powers, chance on hit',
    fn() {
      const worn = Object.values(content.items).filter((i) => i.power && i.slot);
      assert(worn.length > 10, 'legendaries');
      worn.forEach((it, i) => {
        const cls = it.power.cls || (it.classes && it.classes[0]) || CLASSES[i % 5];
        const R = make(cls, { build: buildOf(cls, i % 3), gear: { [it.slot]: { item: it.id } }, seed: i + 1 });
        everything(R, 12);
        checkHits(R.hits(), it.id);
      });
      const sword = Object.values(content.items).find((i) => i.weaponType === 'sword' && i.damage && i.slot === 'main' && !i.power);
      const af = Object.entries(content.affixes).find(([, a]) => a.combat && a.combat.kind === 'onHit');
      const R = make('warden', { gear: { main: { item: sword.id, inst: { ilvl: 40, affixes: [{ id: af[0], value: 10 }] } } } });
      R.fight(20, ['warden_shield_bash', 'warden_strike']);
      checkHits(R.hits(), 'affix');
      assert(R.hits().some((h) => h.lines[0].name === 'Chance on hit'), 'the affix fired');
    },
  },
  {
    name: 'range: targets never die, show real damage, and a pack and a boss are what they say',
    fn() {
      const R = make('warden', { build: 'forge_reaver', level: 50, targets: { kind: 'pack', count: 4, level: 5 } });
      eq(R.targets.length, 4);
      R.fight(20, ['warden_sweeping_blow', 'warden_strike']);
      const m = R.meter();
      assert(m.refills > 0, 'low targets refill');
      for (const t of m.targets) assert(t.hp > 0 && !R.world.get(t.id).dead, 'alive');
      R.setTargets({ kind: 'boss' });
      const b = R.world.get(R.targets[0]);
      assert(R.targets.length === 1 && b.mob.boss && b.mob.elite, 'boss');
      eq(R.meter().total, 0, 'a new target starts a new count');
      R.setTargets({ hold: 0.2 });
      R.fight(5, ['warden_strike']);
      near(R.meter().targets[0].hp / R.meter().targets[0].hpMax, 0.2, 0.01, 'held at 20%');
    },
  },
  {
    name: 'range: targets that hit back: shields soak, incoming hits are broken down too, a cheat-death skill saves her',
    fn() {
      const R = make('mender', { targets: { kind: 'boss', hitBack: true } });
      R.cast('mender_warding_word');
      R.world.enqueue(R.hero.id, { t: 'attack', id: R.targets[0] });
      R.run(20);
      const t = R.meter().taken, inc = R.hits({ incoming: true });
      assert(t.hits > 3 && t.absorbed > 0 && t.total > 0, JSON.stringify(t));
      checkHits(inc, 'incoming');
      // the one cheat-death rule in the sim is an older Warden talent (The Lantern Holds)
      const W = make('warden', { targets: { kind: 'boss', hitBack: true, level: 50 } });
      W.hero.talents = { warden_lantern_the_lantern_holds: 1 };
      W.world.internals.data.forget(W.hero.id);
      W.hero.hp = 1;
      W.world.enqueue(W.hero.id, { t: 'attack', id: W.targets[0] });
      W.run(6);
      eq(W.meter().taken.cheatDeaths, 1);
      W.run(120);
      assert(W.meter().taken.deaths >= 1, 'then she can die');
      W.reset();
      assert(!W.hero.dead && W.hero.hp === W.hero.hpMax && W.meter().taken.deaths === 0, 'reset');
    },
  },
  {
    name: 'range: talents go by the real rules, free, and a change starts a clean count',
    fn() {
      const R = make('scribe', { build: 'wordstorm' });
      const had = R.ranks, n = R.nodes();
      eq(R.setRanks(Object.fromEntries(n.map((x) => [x.id, x.maxRanks]))).reason, 'rules');
      eq(R.setRanks({ nope: 1 }).reason, 'unknown');
      eq(JSON.stringify(R.ranks), JSON.stringify(had), 'a refused change changes nothing');
      R.cast('scribe_inkbolt'); R.run(4);
      assert(R.meter().total > 0);
      eq(R.setRanks({}).ok, true);
      eq(R.meter().total, 0);
      eq(R.points().spent, 0);
    },
  },
  {
    name: 'range: the same seed gives the same fight, another seed another',
    fn() {
      const go = (seed) => { const R = make('inkblade', { build: 'fan_dancer', seed, targets: { kind: 'pack' } }); everything(R, 15); return [R.world.hash(), hashString(JSON.stringify([R.meter(), R.hits()]))].join(); };
      eq(go(5), go(5));
      assert(go(5) !== go(6), 'seeds differ');
    },
  },
  {
    name: 'range: the ledger only reads: the same fight with and without it is the same world',
    fn() {
      for (const cls of CLASSES) {
        const go = (on) => {
          const R = make(cls, { build: buildOf(cls, 1), seed: 3, targets: { kind: 'pack', hitBack: true } }), w = R.world, sk = R.skills();
          if (!on) w.internals.trace = null;
          w.enqueue(R.hero.id, { t: 'attack', id: R.targets[0] });
          for (let i = 0; i < 500; i++) { if (i % 8 === 0) w.enqueue(R.hero.id, { t: 'cast', ability: sk[(i / 8) % sk.length], target: R.targets[0] }); w.step(); }
          return w.hash();
        };
        eq(go(true), go(false), cls);
      }
      eq(duelWorld({ cls: 'warden' }).C.trace, undefined, 'a played world has no ledger');
    },
  },
  {
    name: 'range: sealed: the game content, a running world and a hero\'s gear and talents are untouched',
    fn() {
      const keys = ['classes', 'abilities', 'builds2', 'progression', 'items', 'mobs', 'sets', 'affixes', 'talents', 'hitTable', 'resist'];
      const print = () => hashString(JSON.stringify(keys.map((k) => content[k])));
      const before = print();
      const real = duelWorld({ cls: 'mender', level: 20, builds2: true });
      addMob(real.world, 'brute_20', 14, 15);
      const twin = duelWorld({ cls: 'mender', level: 20, builds2: true });
      addMob(twin.world, 'brute_20', 14, 15);
      const gear = { main: { item: 'x' } }, ranks = { b2_mender_dawnbrand_pure_light: 0 }, saved = JSON.stringify([gear, ranks]);
      for (let i = 0; i < 60; i++) {
        real.world.step(); twin.world.step();
        if (i % 20 === 0) { const R = make('mender', { gear, ranks, seed: i }); everything(R, 5); R.setTargets({ kind: 'boss' }); }
      }
      eq(real.world.hash(), twin.world.hash(), 'the real world went on as if nothing happened');
      eq(print(), before, 'content');
      eq(JSON.stringify([gear, ranks]), saved, 'inputs');
      const src = fs.readFileSync(new URL('../../src/sim/range.js', import.meta.url), 'utf8');
      assert(!/saveFields|restoreWorld/.test(src), 'no save is read or written');
    },
  },
  {
    name: 'compare: a damage talent: before and after on the skills it touches, and the rest say so',
    fn() {
      const c = compareTalent({ content, cls: 'mender', ranks: {} }, { node: 'b2_mender_dawnbrand_searing_name' }, { skills: ['mender_brand', 'mender_kindle', 'mender_mend'] });
      const of = (id) => c.skills.find((s) => s.id === id);
      assert(c.changed && of('mender_brand').changed, c.summary);
      assert(!of('mender_kindle').changed && !of('mender_mend').changed, JSON.stringify(c.skills));
      const total = of('mender_brand').changes.find((x) => x.what === 'total' && x.when === null);
      assert(total.after > total.before && total.change > 0, JSON.stringify(total));
      assert(/changes Brand\.$/.test(c.summary), c.summary);
    },
  },
  {
    name: 'compare: a talent that only works in one situation says which; a counted rule shows over several uses; nothing says nothing',
    fn() {
      const nodes = Object.values(content.builds2.classes).flatMap((x) => Object.values(x.nodes));
      const low = nodes.find((n) => n.byRank[0].mods && n.byRank[0].mods.every((m) => m.when && m.when.targetHpBelow && m.stat === 'damageDone'));
      assert(low, 'a low-health talent');
      const any = low.byRank[0].mods[0].ability, id = Array.isArray(any) ? any[0] : any || content.classes[low.cls].startBar[0];
      const a = compareTalent({ content, cls: low.cls, ranks: {} }, { node: low.id }, { skills: [id] }).skills[0].changes;
      assert(a.length && a.every((x) => x.when && /health/.test(x.when)), `${low.id} ${id} ${JSON.stringify(a)}`);
      const b = compareTalent({ content, cls: 'scribe', ranks: {} }, { node: 'b2_scribe_quill_capital_letter' }, { skills: ['scribe_inkbolt'] });
      assert(b.skills[0].changes.some((x) => /6 times/.test(x.when) && x.after > x.before), JSON.stringify(b));
      assert(b.legal === false && b.notes.some((n) => /talent rules/.test(n)), 'a keystone with no points under it');
      const guard = nodes.find((n) => n.cls === 'warden' && n.byRank[0].mods && n.byRank[0].mods.length && n.byRank[0].mods.every((m) => ['block', 'damageTaken'].includes(m.stat)) && !n.byRank[0].modAbility && !n.byRank[0].procs);
      const c = compareTalent({ content, cls: 'warden', ranks: {} }, { node: guard.id });
      eq(c.changed, false, JSON.stringify(c.skills.filter((s) => s.changed)));
      const m = compareTalent({ content, cls: 'warden', ranks: {} }, { node: 'b2_warden_oathblade_momentum' }, { skills: ['warden_strike'] });
      assert(m.skills[0].changes.some((x) => /6 times/.test(x.when) && x.after > x.before), `Momentum builds up: ${JSON.stringify(m)}`);
      // "nothing" always comes with the reason: a resource, a proc for another skill, something the test does not measure
      for (const name of ['Ebb', 'Balance', 'Etch', 'Deep Well', 'Long Stride', 'Sunburst', 'Throat Cut', 'Gate Charge']) {
        const n = nodes.find((x) => x.name === name), x = compareTalent({ content, cls: n.cls, ranks: {} }, { node: n.id });
        assert(x.changed || x.notes.some((t) => !/do not fit|could not be used/.test(t)), `${name}: ${x.summary}`);
      }
      assert(/changes nothing measured/.test(c.summary) && c.notes.some((n) => /protects you/.test(n)), JSON.stringify(c.notes));
    },
  },
];
