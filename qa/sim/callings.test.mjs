// Epithets, slice 1 (?calling=1; src/data/callings.js, src/sim/builds2.js chooseCalling / callingView, src/sim/data.js
// callingOf; D:/LQOnline/roadmap/done/ascend_report.md "First slice"). The Warden's two Epithets at 40, the points shared
// from 41 (at most level - 40), choosing at the trainer (the first free with one free respec, a change at the respec
// price), the link engine carrying the skill changes, respec, saves (old ones load unchanged; the flag off keeps the
// fields and reads none; an unknown id plays as none; an over-spent build gets its points back), co-op, the HUD view.
import { assert, eq, duelWorld, ofType } from './_fixtures.mjs';
import { applyCalling, CALLINGS, SUGGESTED_CALLINGS, CALLING_WORDS, callingStrings, callingById } from '../../src/data/callings.js';
import { BUILDS2 } from '../../src/data/builds2.js';
import { CLASSES } from '../../src/data/classes.js';

const CLC = applyCalling({}).callings;
const fails = (ev, reason) => ofType(ev, 'b2_fail', (e) => !reason || e.reason === reason);
const cmd = (w, pid, c) => { w.enqueue(pid, c); return w.step(); };
const ep = (c, slug) => `b2_warden_ep_${c}_${slug}`;
function W({ level = 45, flag = true, build = null, cls = 'warden', known = ['warden_strike', 'warden_sweeping_blow', 'warden_slag_brand'] } = {}) {
  const spawns = [{ zone: 'arena', npc: CLASSES[cls].trainer, x: 12, y: 15, dir: 'left' }];
  const d = duelWorld({ cls, level, x: 10, y: 15, learnAll: false, builds2: true, build, spawns, extra: flag ? { callings: CLC } : null });
  for (const k of known) if (d.C.data.abilities[k]) d.C.prog.learn(d.p, k);
  d.C.data.forget(d.p.id);
  const npc = d.world.state.ents.find((u) => u.kind === 'npc');
  return { ...d, w: d.world, npc };
}
const byTrainer = (p, npc) => { p.x = npc.x - 16 * 16; p.y = npc.y; };
const away = (p) => { p.x = 30 * 256 + 128; };
// a Warden at `level` with `n` track points spent on the Shieldwheel path
function spendTracks(C, p, n) { const b = BUILDS2.warden.builds.find((x) => x.id === 'shieldwheel'); for (const id of b.path.slice(0, n)) assert(C.b2.learn(p, { node: id }), `track ${id}: ${C.b2.whyNot(p, id)}`); }

export const tests = [
  {
    name: 'epithets: data: the Warden has two of six nodes each (four of 3 ranks, two big ones), paths of 10 points that the rules allow, a suggestion for each Warden build; every word a draft',
    fn() {
      eq(Object.keys(CALLINGS).join(','), 'warden', 'slice 1 is the Warden only');
      eq(CALLINGS.warden.length, 2);
      for (const c of CALLINGS.warden) {
        eq(c.nodes.length, 6, c.id);
        eq(c.nodes.filter((n) => n.maxRanks === 3).length, 4, `${c.id}: four small`);
        eq(c.nodes.filter((n) => n.maxRanks === 1).length, 2, `${c.id}: two big`);
        eq(c.path.length, 10, `${c.id}: ten points, 41 to 50`);
        assert(c.nodes.some((n) => n.byRank.some((fx) => fx.links && fx.links.length)), `${c.id}: a skill change rides the link engine`);
        for (const id of c.path) assert(c.nodes.some((n) => n.id === id), id);
      }
      for (const b of BUILDS2.warden.builds) assert(CLC.byClass.warden.includes(SUGGESTED_CALLINGS[b.id]), `${b.id} suggests an Epithet`);
      assert(CALLING_WORDS.draft === true);
      for (const [k, v] of callingStrings()) { assert(typeof v === 'string' && v.length, k); assert(!/[\u2012-\u2015]/.test(v), `${k}: no long dash`); }
      eq(callingById('ashen').name, 'the Ashen');
    },
  },
  {
    name: 'epithets: choosing at the trainer from 40: the first free with one free respec; a change at the respec price refunds the Epithet and keeps the tracks; the refusals',
    fn() {
      const { w, pid, p, C, npc } = W({ level: 39 });
      byTrainer(p, npc);
      eq(fails(cmd(w, pid, { t: 'b2_calling', calling: 'ashen' }), 'level').length, 1, 'under 40');
      C.prog.setLevel(p, 45);
      eq(fails(cmd(w, pid, { t: 'b2_calling', calling: 'lanternward_x' }), 'unknown').length, 1, 'not an Epithet');
      away(p);
      eq(fails(cmd(w, pid, { t: 'b2_calling', calling: 'ashen' }), 'range').length, 1, 'away from the trainer');
      byTrainer(p, npc);
      p.inCombat = true;
      eq(fails(cmd(w, pid, { t: 'b2_calling', calling: 'ashen' }), 'combat').length, 1, 'in combat');
      p.inCombat = false;
      spendTracks(C, p, 40);
      p.gold = 0;
      let ev = cmd(w, pid, { t: 'b2_calling', calling: 'ashen' });
      eq(ofType(ev, 'b2_calling', (e) => e.first && e.cost === 0).length, 1, 'the first choice: free');
      eq(p.build.calling, 'ashen'); eq(p.build.callingTaken, true);
      eq(p.build.freeRespec, true, 'one free respec'); eq(p.build.freeRespecWhy, 'calling');
      eq(fails(cmd(w, pid, { t: 'b2_calling', calling: 'ashen' }), 'same').length, 1, 'already');
      for (let i = 0; i < 3; i++) cmd(w, pid, { t: 'b2_learn', node: ep('ashen', 'kiln_heat') });
      eq(p.build.callingRanks[ep('ashen', 'kiln_heat')], 3);
      const tracks = JSON.stringify(p.build.ranks);
      // a change while the free respec is owed: free, and it uses it
      ev = cmd(w, pid, { t: 'b2_calling', calling: 'lanternward' });
      eq(ofType(ev, 'b2_calling', (e) => !e.first && e.cost === 0 && e.was === 'ashen').length, 1, 'free while a free respec is owed');
      eq(p.build.freeRespec, false, 'it used the free respec');
      eq(JSON.stringify(p.build.callingRanks), '{}', 'the Epithet points came back');
      eq(JSON.stringify(p.build.ranks), tracks, 'the tracks are kept');
      // then the respec price (the first trainer respec is free by the rules; use it up)
      p.build.respecs = 1;
      const price = C.b2.respecCost(p).cost;
      assert(price > 0, `a price ${price}`);
      p.gold = price - 1;
      eq(fails(cmd(w, pid, { t: 'b2_calling', calling: 'ashen' }), 'gold').length, 1, 'not enough gold');
      p.gold = price;
      ev = cmd(w, pid, { t: 'b2_calling', calling: 'ashen' });
      eq(ofType(ev, 'b2_calling', (e) => e.cost === price).length, 1, 'the respec price');
      eq(p.gold, 0);
    },
  },
  {
    name: 'epithets: points are shared from 41 (at most level - 40, never past the hero\'s total); tiers need 2, 4 and 6; undo; respec refunds them; the gold star follows the Epithet',
    fn() {
      const { w, pid, p, C, npc } = W({ level: 40 });
      byTrainer(p, npc);
      cmd(w, pid, { t: 'b2_calling', calling: 'ashen' });
      eq(C.b2.whyNot(p, ep('ashen', 'kiln_heat')), 'epithet', 'at 40: no Epithet points yet');
      C.prog.setLevel(p, 43);
      eq(C.b2.points(p).calling.cap, 3);
      eq(C.b2.whyNot(p, ep('ashen', 'ash_edge')), 'tier', 'tier 2 needs 2');
      eq(C.b2.whyNot(p, ep('lanternward', 'warm_shield')), 'calling', 'the other Epithet');
      eq(C.b2.suggested(p), ep('ashen', 'kiln_heat'), 'the gold star: the Epithet path');
      for (let i = 0; i < 3; i++) assert(C.b2.learn(p, { node: ep('ashen', 'kiln_heat') }));
      eq(C.b2.whyNot(p, ep('ashen', 'cinder_skin')), 'epithet', 'three points at 43');
      eq(C.b2.points(p).spent, 3); eq(C.b2.points(p).free, 40);
      spendTracks(C, p, 40);
      eq(C.b2.points(p).free, 0, 'shared: 40 on the tracks and 3 in the Epithet use all 43');
      eq(C.b2.whyNot(p, BUILDS2.warden.builds.find((x) => x.id === 'shieldwheel').path[40]), 'points', 'no track point left');
      C.prog.setLevel(p, 50);
      for (let i = 0; i < 3; i++) assert(C.b2.learn(p, { node: ep('ashen', 'ash_edge') }));
      assert(C.b2.learn(p, { node: ep('ashen', 'ashfall') }), 'tier 3 with 6');
      assert(C.b2.learn(p, { node: ep('ashen', 'forgeborn') }), `tier 4 with 7: ${C.b2.whyNot(p, ep('ashen', 'forgeborn'))}`);
      // undo the last (the capstone), then a tier-2 rank that the capstone no longer needs
      eq(ofType(cmd(w, pid, { t: 'b2_undo' }), 'b2_talent', (e) => e.kind === 'undo' && e.node === ep('ashen', 'forgeborn')).length, 1, 'undo an Epithet point');
      eq(p.build.callingRanks[ep('ashen', 'forgeborn')], undefined);
      // respec: both refunded, the Epithet kept
      p.build.freeRespec = true;
      eq(ofType(cmd(w, pid, { t: 'b2_respec' }), 'b2_respec').length, 1);
      eq(JSON.stringify(p.build.ranks), '{}'); eq(JSON.stringify(p.build.callingRanks), '{}'); eq(p.build.calling, 'ashen', 'the Epithet stays');
    },
  },
  {
    name: 'epithets: the skill changes ride the link engine: Kiln Heat and Ash Edge reach fire, Forgeborn turns Strike to fire and so brings Ashfall to it; the cache key moves with the ranks',
    fn() {
      const { w, pid, p, C, npc } = W({ level: 50 });
      byTrainer(p, npc);
      cmd(w, pid, { t: 'b2_calling', calling: 'ashen' });
      const strike = () => C.data.ability(p, 'warden_strike');
      eq(strike().effects.find((f) => f.type === 'damage').school || strike().school, 'physical', 'Strike is steel');
      const before = C.data.talentInfo(p).key;
      for (const id of CALLINGS.warden[0].path.slice(0, 8)) assert(C.b2.learn(p, { node: id }), `${id}: ${C.b2.whyNot(p, id)}`);
      assert(C.data.talentInfo(p).key !== before, 'the key moved');
      const s = strike();
      eq(s.effects.find((f) => f.type === 'damage').school, 'fire', 'Forgeborn: Strike hits with fire');
      assert(s.effects.some((f) => f.type === 'aura' && f.aura && f.aura.id === 'ep_ashfall'), 'Ashfall reaches the converted Strike');
      const hit = s.effects.find((f) => f.type === 'damage');
      assert(Math.abs((hit.mult || 1) - 1.09) < 1e-6, `Ash Edge rank 3: x1.09 (${hit.mult})`);
      // Lanternward's area link: Sweeping Blow heals the Warden
      const L = W({ level: 50 });
      byTrainer(L.p, L.npc);
      cmd(L.w, L.pid, { t: 'b2_calling', calling: 'lanternward' });
      for (const id of CALLINGS.warden[1].path.slice(0, 6)) assert(L.C.b2.learn(L.p, { node: id }), id);
      assert(L.C.data.ability(L.p, 'warden_sweeping_blow').effects.some((f) => f.type === 'heal' && f.to === 'self'), 'Kindly Blow: an area blow heals');
      assert(!L.C.data.ability(L.p, 'warden_strike').effects.some((f) => f.type === 'heal'), 'not a one-foe Strike');
    },
  },
  {
    name: 'epithets: saves: round trip; old saves load unchanged; the flag off keeps the fields byte for byte and reads none; an unknown id plays as none; an over-spent build gets its Epithet points back and a free respec',
    fn() {
      const { w, pid, p, C, npc } = W({ level: 50 });
      byTrainer(p, npc);
      cmd(w, pid, { t: 'b2_calling', calling: 'ashen' });
      for (const id of CALLINGS.warden[0].path.slice(0, 5)) C.b2.learn(p, { node: id });
      const saved = C.b2.saveOf(p);
      eq(saved.calling, 'ashen'); eq(Object.values(saved.callingRanks).reduce((a, b) => a + b, 0), 5);
      // round trip, flag on
      const A = W({ level: 50, build: saved });
      eq(JSON.stringify(A.C.b2.saveOf(A.p)), JSON.stringify(saved), 'flag on: the same build back');
      eq(A.C.b2.points(A.p).calling.spent, 5);
      // flag off: kept byte for byte, counts for nothing, no calling in the HUD
      const B = W({ level: 50, flag: false, build: saved });
      eq(JSON.stringify(B.C.b2.saveOf(B.p)), JSON.stringify(saved), 'flag off: kept as stored');
      eq(B.C.b2.points(B.p).spent, 0, 'flag off: no Epithet point counts');
      eq(B.C.b2.points(B.p).calling, undefined, 'flag off: no calling field in points');
      assert(!B.C.data.talentInfo(B.p).key.includes('|cl|'), 'flag off: not in the cache key');
      eq(fails(cmd(B.w, B.pid, { t: 'b2_calling', calling: 'ashen' }), 'off').length, 1, 'flag off: refused');
      assert(!('calling' in B.w.snapshot().hud[B.pid].builds2), 'flag off: no HUD view');
      // an old save (no fields): unchanged by a flag-on load
      const old = C.b2.saveOf(W({ level: 50, flag: false }).p);
      const O = W({ level: 50, build: old });
      eq(JSON.stringify(O.C.b2.saveOf(O.p)), JSON.stringify(old), 'an old save loads unchanged');
      // an unknown id: plays as none, kept
      const U = W({ level: 50, build: { ...saved, calling: 'stormward' } });
      eq(U.C.b2.points(U.p).calling.spent, 0); eq(U.C.data.callingOf(U.p), null);
      eq(U.p.build.calling, 'stormward', 'kept as stored');
      // over-spent: 50 track points spent in a flag-off game, plus 5 in the Epithet
      const X = W({ level: 50, flag: false, build: saved });
      spendTracks(X.C, X.p, 50);
      const over = X.C.b2.saveOf(X.p);
      const Y = W({ level: 50, build: over });
      eq(JSON.stringify(Y.p.build.callingRanks), '{}', 'the Epithet points come back');
      eq(Object.values(Y.p.build.ranks).reduce((a, b) => a + b, 0), 50, 'the tracks are kept');
      eq(Y.p.build.freeRespec, true); eq(Y.p.build.freeRespecWhy, 'calling');
      eq(Y.p.build.calling, 'ashen', 'the Epithet itself is kept');
    },
  },
  {
    name: 'epithets: co-op: a host with the flag runs a guest\'s Epithet; a host without it keeps the fields, counts nothing, and its HUD has no Epithet',
    fn() {
      const { p, C, npc, w, pid } = W({ level: 50 });
      byTrainer(p, npc);
      cmd(w, pid, { t: 'b2_calling', calling: 'lanternward' });
      for (const id of CALLINGS.warden[1].path.slice(0, 4)) C.b2.learn(p, { node: id });
      const blob = C.b2.saveOf(p);
      for (const flag of [true, false]) {
        const host = W({ level: 50, flag, cls: 'mender', known: [] });
        const gid = host.w.addPlayer({ name: 'G', cls: 'warden', zone: 'arena', x: 11, y: 15, level: 50, gearMode: 'design', build: blob });
        host.w.step();
        const g = host.w.get(gid);
        eq(host.C.b2.points(g).spent, flag ? 4 : 0, `flag ${flag}: Epithet points count`);
        eq(JSON.stringify(host.C.b2.saveOf(g).callingRanks), JSON.stringify(blob.callingRanks), `flag ${flag}: the guest's fields come back`);
        eq('calling' in host.w.snapshot().hud[gid].builds2, flag, `flag ${flag}: the HUD view`);
      }
    },
  },
  {
    name: 'epithets: the HUD view: options, chosen, points, the trainer and the price; under 40 shut',
    fn() {
      const { w, pid, p, C, npc } = W({ level: 38 });
      w.step();
      let v = w.snapshot().hud[pid].builds2.calling;
      eq(v.open, false); eq(v.options.join(','), 'ashen,lanternward'); eq(v.chosen, null);
      C.prog.setLevel(p, 44);
      byTrainer(p, npc);
      w.step();
      v = w.snapshot().hud[pid].builds2.calling;
      eq(v.open, true); eq(v.trainerNear, true); eq(v.cap, 4); eq(v.spent, 0); eq(v.changeCost, 0, 'the first: free');
      cmd(w, pid, { t: 'b2_calling', calling: 'ashen' });
      cmd(w, pid, { t: 'b2_learn', node: ep('ashen', 'kiln_heat') });
      v = w.snapshot().hud[pid].builds2.calling;
      eq(v.chosen, 'ashen'); eq(v.spent, 1); eq(v.ranks[ep('ashen', 'kiln_heat')], 1); eq(v.why[ep('ashen', 'ash_edge')], 'tier');
      eq(v.suggested, ep('ashen', 'kiln_heat'));
    },
  },
];
