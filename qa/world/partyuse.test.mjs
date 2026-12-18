// partyuse (BACKLOG 187): quest USE and RESCUE goals (a node: Stranded's villagers, the drowned bells, stone rubbings; a relit
// lamp; an inked survey mark) count for every party member in the zone who has the quest, alive or dead, as kills already
// do (world.js questShare). Mob drops stay per hero. A node one partner used never blocks the others from the credit, two
// partners on one node at once are not paid twice, and the partner's chat line says whose help it was.
import { assert, eq, content } from './_harness.mjs';
import { createWorld } from '../../src/sim/index.js';
import { tideAt } from '../../src/sim/realm_mech.js';
import { eventLines } from '../../src/ui/eventlog.js';
import { contentOnly45 } from './_cap45.mjs';
import { contentOnly50 } from './_cap50.mjs';

const C = content(), Z = C.zones.valewyn, Q = 'vw_stranded';
const run = (w, n, pred = null) => { const out = []; for (let i = 0; i < n; i++) { const ev = w.step(); out.push(...ev); if (pred && pred(ev)) break; } return out; };
const nodesOf = (w) => w.state.ents.filter((o) => /^vw_stranded_/.test(o.template || ''));
const clear = (w) => { for (const m of w.state.ents) if (m.kind === 'mob') { m.x = 10 * 256; m.y = 10 * 256; m.threat = {}; m.target = null; } };
const use = (w, e, o) => { e.x = o.x + 256; e.y = o.y; e.hp = e.hpMax; w.enqueue(e.id, { t: 'interact', id: o.id }); };
const active = (counts = [0]) => ({ [Q]: { state: 'active', counts, at: 0 } });
/** Valewyn at high tide with heroes from specs ({ name, party, quests, zone, far }), the foes sent away. */
function tideWorld(seed, specs) {
  const w = createWorld({ seed, content: C });
  const H = specs.map((s) => w.get(w.addPlayer({ name: s.name, cls: 'mender', zone: 'valewyn', x: 300, y: 106, level: 4, questsDone: ['vw_wet_feet'],
    quests: s.quests === undefined ? active() : s.quests, ...(s.party != null ? { party: s.party } : {}) })));
  run(w, 3700, () => tideAt(Z, w.tick).high); run(w, 12); clear(w);
  return { w, H };
}
const cnt = (h) => (h.quests[Q] ? h.quests[Q].counts[0] : null);

export const tests = [
  {
    name: 'partyuse: one bandaging counts for a far partner in the zone and a dead one, with a chat line; not for a stranger, another zone or no quest',
    fn() {
      const { w, H } = tideWorld(7, [{ name: 'Ann', party: 1 }, { name: 'Bo', party: 1 }, { name: 'Cy', party: 1 }, { name: 'Di' }, { name: 'Ed', party: 1 }, { name: 'Flo', party: 1, quests: {} }]);
      const [a, b, c, d, e, f] = H;
      b.x = 300 * 256; b.y = 106 * 256;                                    // in town, far from the quarter
      c.dead = true; c.hp = 0; c.respawnAt = 1e9;                          // dead in the zone
      e.zone = C.start.zone;                                               // another zone
      const ev = (use(w, a, nodesOf(w)[0]), run(w, 44));
      eq([a, b, c, d, e].map(cnt).join(), '1,1,1,0,0', 'Ann, far Bo, dead Cy get it; stranger Di and Ed away do not');
      eq(Object.keys(f.quests).length, 0, 'no quest, nothing added');
      const prog = ev.find((x) => x.type === 'quest' && x.id === b.id && x.kind === 'progress');
      eq(prog.by, 'Ann', 'progress names the user');
      const line = eventLines(prog, { me: b.id })[0].text;
      assert(line.endsWith("1/5 (Ann's help counts for you)"), line);
      assert(!ev.some((x) => x.type === 'quest' && x.id === a.id && x.by), "the user's own line is plain");
      const loot = ev.find((x) => x.type === 'loot' && x.id === b.id);
      eq(loot && loot.by, 'Ann', 'the partner loot line names the user');
      // a kill line still says kill
      assert(eventLines({ type: 'quest', id: b.id, quest: Q, kind: 'progress', cur: 1, need: 5, by: 'Ann' }, { me: b.id })[0].text.endsWith("(Ann's kill counts for you)"), 'kill line unchanged');
    },
  },
  {
    name: 'partyuse: two partners bandaging one villager at once get one each, not two; a full hero may still bandage for a partner who needs it',
    fn() {
      const { w, H: [a, b] } = tideWorld(8, [{ name: 'Ann', party: 1 }, { name: 'Bo', party: 1 }]);
      const N = nodesOf(w);
      use(w, a, N[0]); use(w, b, N[0]); run(w, 50);
      eq([a, b].map(cnt).join(), '1,1', 'one each');
      assert(!a.questChannel && !b.questChannel, 'both bandages ended');
      // Ann is done; Bo still needs four. Ann bandages for him: he counts, she keeps 5 and no spare item.
      a.quests[Q].counts[0] = 5; const bag = (h) => (h.qbag || []).concat(h.bag || []).filter((x) => x && x.item === 'vw_safe_villager').reduce((s, x) => s + (x.qty || 1), 0);
      const before = bag(a);
      const up = N.find((o) => !o.dead);
      const ev = (use(w, a, up), run(w, 44));
      assert(!ev.some((x) => x.type === 'interact_fail' && x.src === a.id), 'not refused');
      eq(cnt(b), 2, 'Bo counts'); eq(bag(a), before, 'Ann gets no spare');
      // and alone (no partner needs it) a full hero is still told no, as before
      b.quests[Q].counts[0] = 5; b.quests[Q].state = 'ready';
      const ev2 = (use(w, a, N.find((o) => !o.dead)), run(w, 3));
      assert(ev2.some((x) => x.type === 'interact_fail' && x.src === a.id && x.reason === 'not_needed'), 'nobody needs it: not_needed');
    },
  },
  {
    name: 'partyuse: a once-per-hero node (stone rubbing) shared is used for the partner too, so he cannot take it twice; solo play unchanged',
    fn() {
      const w = createWorld({ seed: 3, content: C });
      const q = Object.values(C.quests).find((x) => x.objectives.some((o) => o.kind === 'collect' && o.item === 'stone_rubbing'));
      const qs = () => ({ [q.id]: { state: 'active', counts: q.objectives.map(() => 0), at: 0 } });
      const st = w.state.ents.find((x) => x.template === 'stone_1');
      const mk = (name, party) => w.get(w.addPlayer({ name, cls: 'warden', zone: st.zone, x: Math.floor(st.x / 256), y: Math.floor(st.y / 256), level: 10, quests: qs(), ...(party ? { party } : {}) }));
      const a = mk('Ann', 1), b = mk('Bo', 1), s = mk('Sol', null);
      clear(w);
      const i = q.objectives.findIndex((o) => o.item === 'stone_rubbing');
      const go = (p) => { p.x = st.x; p.y = st.y; p.hp = p.hpMax; w.enqueue(p.id, { t: 'interact', id: st.id }); return run(w, 4 + Math.round((st.node.channel || 0) * 20)); };
      go(a);
      eq(a.quests[q.id].counts[i], 1, 'Ann'); eq(b.quests[q.id].counts[i], 1, 'Bo by sharing');
      assert(b.nodesUsed.includes('stone_1'), 'used for Bo too');
      const ev = go(b);
      assert(ev.some((x) => x.type === 'interact_fail' && x.src === b.id && x.reason === 'used'), 'Bo cannot take it again');
      eq(b.quests[q.id].counts[i], 1, 'still one');
      go(s); eq(s.quests[q.id].counts[i], 1, 'a stranger takes his own as before');
    },
  },
  {
    name: 'partyuse: mob drops stay per hero (a dead partner gets no copy of the killer\'s quest drop; rolls are each hero\'s own, BACKLOG 201)',
    fn() {
      const q = Object.values(C.quests).find((x) => x.objectives.some((o) => o.kind === 'collect' && o.item === 'shrine_bell_shard'));
      const w = createWorld({ seed: 2, content: C, systems: [{ id: 'k', tick: () => { while (todo.length) todo.shift()(); } }] });
      const todo = [];
      const mk = (name) => w.get(w.addPlayer({ name, cls: 'warden', zone: 'valewyn', x: 300, y: 106, level: 10, party: 1, quests: { [q.id]: { state: 'active', counts: q.objectives.map(() => 0), at: 0 } } }));
      const a = mk('Ann'), b = mk('Bo'); run(w, 2);
      b.dead = true; b.hp = 0; b.respawnAt = 1e12;   // dead: no roll of his own, and the killer's drop is not shared
      const mobId = Object.keys(C.mobs).find((id) => ((C.mobs[id].loot || {}).table || []).some((t) => t.item === 'shrine_bell_shard' && t.chance >= 1));
      const m = w.get(w.spawnMob({ mob: mobId, zone: 'valewyn', x: 301, y: 106 }));
      todo.push(() => { m.tagger = a.id; w.internals.combat.kill(m, a); }); run(w, 2);
      const has = (h) => (h.qbag || []).concat(h.bag || []).some((x) => x && x.item === 'shrine_bell_shard');
      assert(has(a), 'the killer gets the shards'); assert(!has(b), 'the partner does not');
    },
  },
  {
    name: 'partyuse: a relit lamp (Keep It Lit) and an inked survey mark count for the partner in the zone too',
    fn() {
      {
        const w = createWorld({ seed: 4, content: contentOnly45('lampfall') });
        const lq = w.internals.content.lampQuests.find((x) => x.quest === 'lf_keep_it_lit');
        const qs = () => ({ lf_keep_it_lit: { state: 'active', counts: w.internals.content.quests.lf_keep_it_lit.objectives.map(() => 0), at: 0 } });
        const a = w.get(w.addPlayer({ name: 'Ann', cls: 'warden', zone: 'lampfall', x: 71, y: 92, party: 1, quests: qs() }));
        const b = w.get(w.addPlayer({ name: 'Bo', cls: 'warden', zone: 'lampfall', x: 71, y: 92, party: 1, quests: qs() }));
        w.setLevel(a.id, 42); w.setLevel(b.id, 42); run(w, 3);
        const LP = w.internals.lamps;
        const ob = w.state.ents.find((x) => x.kind === 'object' && x.node && x.node.lamp === lq.lamps[0]);
        LP.snuff('lampfall', { id: lq.lamps[0], hub: false }, null);   // dark, so it can be relit
        clear(w); a.x = ob.x; a.y = ob.y; a.hp = a.hpMax;
        const ev = (w.enqueue(a.id, { t: 'interact', id: ob.id }), run(w, 60));
        const i = w.internals.content.quests.lf_keep_it_lit.objectives.findIndex((o) => o.item === lq.item);
        assert(ev.some((x) => x.type === 'cast_stop' && x.src === a.id && x.reason === 'done'), `relit (${JSON.stringify(ev.filter((x) => x.src === a.id || x.id === a.id).slice(0, 4))})`);
        eq(a.quests.lf_keep_it_lit.counts[i], 1, 'Ann'); eq(b.quests.lf_keep_it_lit.counts[i], 1, 'Bo');
      }
      {
        const w = createWorld({ seed: 11, content: contentOnly50('far_margin') });
        const Cq = w.internals.content;
        const qs = () => ({ fm_three_marks_west: { state: 'active', counts: Cq.quests.fm_three_marks_west.objectives.map(() => 0), at: 0 } });
        const a = w.get(w.addPlayer({ name: 'Ann', cls: 'warden', zone: 'far_margin', x: 71, y: 92, party: 1, quests: qs() }));
        const b = w.get(w.addPlayer({ name: 'Bo', cls: 'warden', zone: 'far_margin', x: 71, y: 92, party: 1, quests: qs() }));
        w.setLevel(a.id, 47); w.setLevel(b.id, 47); run(w, 3); clear(w);
        const o = w.state.ents.find((x) => x.kind === 'object' && x.node && x.node.mark === 'fm_mark_reach_s');
        a.x = o.x; a.y = o.y; w.enqueue(a.id, { t: 'interact', id: o.id }); run(w, 70);
        eq(a.quests.fm_three_marks_west.counts[0], 1, 'Ann'); eq(b.quests.fm_three_marks_west.counts[0], 1, 'Bo');
        assert(!(b.margin || []).includes('fm_mark_reach_s'), 'the inking itself stays Ann`s');
      }
    },
  },
];
