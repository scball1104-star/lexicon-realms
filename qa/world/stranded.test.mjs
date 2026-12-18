// questfix (2026-12-17): Valewyn's "Stranded", played as a new player would: low and high tide, the Drowned that do not
// count, the bandage channel, two heroes on it together (the host and the friend's own frames), save and reload, hand-in.
import { assert, eq, content, reachable } from './_harness.mjs';
import { createWorld } from '../../src/sim/index.js';
import { tideAt } from '../../src/sim/realm_mech.js';
import { framesFor, createFrameState, applyFrame } from '../../src/net/frames.js';
import { buildHudModel } from '../../src/ui/uivm.js';
import { setQuests } from '../../src/ui/gamedata.js';

const C = content(), Z = C.zones.valewyn, Q = 'vw_stranded';
setQuests(C.quests, C.npcs);
const run = (w, n, pred = null) => { const out = []; for (let i = 0; i < n; i++) { const ev = w.step(); out.push(...ev); if (pred && pred(ev)) break; } return out; };
const goTo = (e, tx, ty) => { e.zone = 'valewyn'; e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; };
const toTide = (w, f) => run(w, 3700, () => f(tideAt(Z, w.tick)));
const nodesOf = (w) => w.state.ents.filter((o) => /^vw_stranded_/.test(o.template || ''));
/** The Drowned and the snappers sent away, so a channel is broken only when a test wants it. */
const clear = (w) => { for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === 'valewyn') { m.x = 10 * 256; m.y = 10 * 256; m.threat = {}; m.target = null; } };
function hero(w, name, spec = {}) {
  const id = w.addPlayer({ name, cls: 'mender', zone: 'valewyn', x: 300, y: 106, level: 4, questsDone: ['vw_wet_feet'], ...spec });
  return w.get(id);
}
const take = (w, e) => {
  const orla = w.state.ents.find((x) => x.template === 'vw_orla');
  e.x = orla.x + 128; e.y = orla.y; w.enqueue(e.id, { t: 'quest_accept', quest: Q, npc: orla.id }); run(w, 2);
  assert(e.quests[Q], 'taken'); return orla;
};
const use = (w, e, o) => { e.x = o.x + 256; e.y = o.y; e.hp = e.hpMax; w.enqueue(e.id, { t: 'interact', id: o.id }); };
const model = (snap, id) => buildHudModel({ hud: snap.hud[id], player: { id }, tick: snap.tick }, snap, { state: {}, zones: C.zones, zoneNames: C.zoneNames });

export const tests = [
  {
    name: 'Stranded: one hero can finish it: shut at low tide, all six villagers in reach on foot, five rescued in one tide, kept over a save, handed in',
    fn() {
      const w = createWorld({ seed: 4, content: C });
      const e = hero(w, 'Ann'); const orla = take(w, e);
      eq(nodesOf(w).length, 6, 'six villagers');
      const ok = reachable('valewyn');
      for (const o of nodesOf(w)) {
        const tx = Math.floor(o.x / 256), ty = Math.floor((o.y - 1) / 256);
        let in2 = false; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.hypot(dx, dy) <= 2 && ok(tx + dx, ty + dy)) in2 = true;
        assert(in2, `${o.template} can be reached on foot`);
      }
      run(w, 12);
      assert(nodesOf(w).every((o) => o.dead), 'low tide: nobody out');
      let m = model(w.snapshot(), e.id), q = m.quests.find((x) => x.id === Q);
      assert(/^Bandage stranded villagers at high tide$/.test(q.objectives[0].text), `goal: ${q.objectives[0].text}`);
      assert(/^High tide in \d:\d\d$/.test(q.note), `low tide says when: ${q.note}`);
      eq(m.questNodes.length, 0, 'no marks at low tide');
      const t0 = toTide(w, (t) => t.high) && w.tick; run(w, 12); clear(w);
      goTo(e, 424, 209); run(w, 12);
      assert(e.auras.some((a) => a.id === 'realm_wading'), 'wading');
      m = model(w.snapshot(), e.id); q = m.quests.find((x) => x.id === Q);
      assert(/^High tide now: \d:\d\d left$/.test(q.note), `high tide says how long: ${q.note}`);
      eq(m.questNodes.length, 6, 'a mark on each villager');
      eq(m.minimap.markers.filter((k) => k.kind === 'node').length, 6, 'on the map too');
      for (const o of nodesOf(w).slice(0, 3)) { use(w, e, o); run(w, 10); assert(w.snapshot().hud[e.id].cast.name === 'Stranded Villager', 'the bandaging shows on the cast bar'); run(w, 34); }
      eq(e.quests[Q].counts[0], 3, 'three');
      // save and reload: the client saves the hero's public fields
      const s = JSON.parse(JSON.stringify(w.snapshot().entities.find((x) => x.id === e.id)));
      const w2 = createWorld({ seed: 4, content: C });
      const b = hero(w2, 'Ann', { quests: s.quests, qbag: s.qbag, bag: s.bag, questsDone: s.questsDone });
      run(w2, 4); eq(b.quests[Q].counts[0], 3, 'three after a reload');
      for (const o of nodesOf(w).slice(3, 5)) { use(w, e, o); run(w, 44); }
      eq(e.quests[Q].state, 'ready', 'five is enough');
      assert(w.tick - t0 < 1800, 'in one high tide');
      e.x = orla.x + 128; e.y = orla.y; w.enqueue(e.id, { t: 'quest_turnin', quest: Q, npc: orla.id, choice: 0 }); run(w, 3);
      assert(e.questsDone.includes(Q), 'handed in');
    },
  },
  {
    name: 'Stranded: killing a Drowned does not count and says so, once; a hit breaks the bandaging and the next try works',
    fn() {
      const todo = [];
      const w = createWorld({ seed: 5, content: C, systems: [{ id: 'killer', tick: () => { while (todo.length) todo.shift()(); } }] });
      const e = hero(w, 'Ann'); take(w, e); toTide(w, (t) => t.level >= 0.65); run(w, 12); clear(w);
      const hints = [];
      for (const m of w.state.ents.filter((x) => x.template === 'vw_drowned' && !x.dead).slice(0, 2)) { e.x = m.x + 256; e.y = m.y; m.tagger = e.id; todo.push(() => w.internals.combat.kill(m, e)); hints.push(...run(w, 2).filter((x) => x.type === 'quest_hook' && x.hint)); }
      assert(w.state.ents.filter((x) => x.template === 'vw_drowned').length && e.xp > 0, 'the kills landed');
      eq(e.quests[Q].counts[0], 0, 'no credit'); eq(hints.length, 1, 'told once'); assert(/do not count/.test(hints[0].lines[0]), 'in words');
      assert(!('questHints' in w.snapshot().entities.find((x) => x.id === e.id)), 'never in the save');
      const o = nodesOf(w)[0];
      use(w, e, o); run(w, 10); assert(e.questChannel, 'bandaging'); e.hp -= 5;
      const ev = run(w, 3); assert(ev.some((x) => x.type === 'cast_stop' && x.reason === 'interrupt'), 'broken by a hit'); eq(e.quests[Q].counts[0], 0);
      use(w, e, o); run(w, 44); eq(e.quests[Q].counts[0], 1, 'the next try works');
    },
  },
  {
    name: 'Stranded: a bandaging the tide turns on still counts, and that villager does not stand there at low tide',
    fn() {
      const w = createWorld({ seed: 6, content: C });
      const e = hero(w, 'Ann'); take(w, e);
      toTide(w, (t) => t.high && !t.rising && t.left <= 1); clear(w);
      const o = nodesOf(w)[0];
      use(w, e, o); run(w, 44);
      assert(!tideAt(Z, w.tick).high, 'the tide turned'); eq(e.quests[Q].counts[0], 1, 'it counts');
      run(w, 500); assert(!tideAt(Z, w.tick).high && o.dead, 'gone at low tide');
      toTide(w, (t) => t.high); run(w, 12); assert(!o.dead, 'back with the next high tide');
    },
  },
  {
    name: 'Stranded in co-op: host and friend both finish, two can bandage one villager together, and the friend sees the same marks and bar',
    fn() {
      const w = createWorld({ seed: 7, content: C });
      const a = hero(w, 'Ann', { party: 1 }), b = hero(w, 'Bo', { party: 1 }); take(w, a); take(w, b);
      toTide(w, (t) => t.high); run(w, 12); clear(w);
      const N = nodesOf(w), fr = framesFor(b.id), st = createFrameState(b.id);
      use(w, a, N[0]); use(w, b, N[0]); run(w, 20);
      const snap = applyFrame(st, JSON.parse(JSON.stringify(fr.frame(w.snapshot()))));
      const m = model(snap, b.id);
      eq(m.questNodes.length, 6, "the friend's screen marks them"); eq(m.castBar.name, 'Stranded Villager', "the friend's bar"); assert(/High tide now/.test(m.quests[0].note), "the friend's tide clock");
      run(w, 24); eq(a.quests[Q].counts[0], 1, 'host credit'); eq(b.quests[Q].counts[0], 1, 'friend credit');
      let late = null; use(w, b, N[0]); late = run(w, 2).find((x) => x.type === 'interact_fail'); eq(late && late.reason, 'empty', 'just rescued: wait for the next');
      // apart now, each taking whoever is still out (a rescued villager's place fills again after 20 s)
      for (let i = 0; i < 40 && [a, b].some((p) => p.quests[Q].state !== 'ready'); i++) {
        const up = N.filter((x) => !x.dead), go = [a, b].filter((p) => p.quests[Q].state !== 'ready');
        go.forEach((p, k) => { if (up[k]) use(w, p, up[k]); });
        run(w, 44);
      }
      assert(tideAt(Z, w.tick).high, 'both inside one high tide');
      eq(a.quests[Q].state, 'ready', 'host done'); eq(b.quests[Q].state, 'ready', 'friend done');
    },
  },
  {
    // partyuse (BACKLOG 187): a partner in the zone gets the use's credit at once; a hero outside the party waits 30 s at most
    name: 'gather quests, everywhere: a party partner in the zone gets each use too; a stranger is blocked 30 s at most, then gets it',
    fn() {
      const list = Object.entries(C.zones).flatMap(([zone, zz]) => (zz.nodes || []).filter((n) => n.item && !n.tide).map((n) => ({ ...n, zone })));
      const qs = {}, one = [];
      for (const q of Object.values(C.quests)) for (const o of q.objectives) {
        const n = o.kind === 'collect' && list.find((x) => x.item === o.item);
        if (n && !one.includes(n)) { one.push(n); qs[q.id] = { state: 'active', counts: q.objectives.map(() => 0), at: 0 }; }
      }
      assert(one.length >= 10, `gather quests: ${one.length}`);
      const w = createWorld({ seed: 9, content: C });
      const spec = (party) => ({ ...(party ? { party } : {}), level: 50, quests: JSON.parse(JSON.stringify(qs)) });
      const a = hero(w, 'Ann', spec(1)), b = hero(w, 'Bo', spec(1)), c = hero(w, 'Cy', spec(null));
      const has = (p, n) => (p.qbag || []).concat(p.bag || []).some((x) => x && x.item === n.item);
      const go = (p, o) => { p.zone = o.zone; p.x = o.x; p.y = o.y; p.hp = p.hpMax; p.questChannel = null; w.enqueue(p.id, { t: 'interact', id: o.id }); };
      // nothing to fight: this is about the nodes
      for (const m of w.state.ents) if (m.kind === 'mob') { m.x = 256; m.y = 512; }
      for (const n of one) {
        const o = w.state.ents.find((x) => x.template === n.id && x.zone === n.zone);
        assert((n.respawn || 30) <= 30, `${n.id} comes back in ${n.respawn} s`);
        b.zone = o.zone; b.x = o.x + 40 * 256; b.y = o.y;       // the partner is far off in the same zone
        go(a, o); run(w, 4 + Math.round((n.channel || 0) * 20)); assert(has(a, n), `${n.id}: the first hero gets it`);
        assert(has(b, n), `${n.id}: his partner in the zone gets it too`);
        go(c, o); run(w, 2);
        if (!n.perPlayer) assert(!has(c, n), `${n.id}: gone for a moment for a stranger`);
      }
      run(w, 620);
      for (const n of one) { const o = w.state.ents.find((x) => x.template === n.id && x.zone === n.zone); if (!has(c, n)) { go(c, o); run(w, 4 + Math.round((n.channel || 0) * 20)); } assert(has(c, n), `${n.id}: then the stranger gets it`); }
    },
  },
];
