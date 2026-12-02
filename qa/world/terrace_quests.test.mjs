// Keepers' Terrace's foes, quests, Hollis's board and named drops, and the whole stage played with quest commands (cap 40,
// stage 2, 2026-11-28; D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md sections 4, 5 and 8). The foe families on the live
// curve, a pack of 2 or 3 on every camp spot at its level, the Pruner alone between its two lamps; twelve quests whose
// givers stand somewhere and whose objectives can be done, XP by the formula and the stage's 70% budget; the board's three
// dailies; the 1% named pieces at ilvl 38; and the chain #1 to #12 played through, the Stacks entered with delve_enter.
// Sim only, on a cap 40 copy of the content (qa/world/_cap40.mjs).
import { assert, eq, content, reachable } from './_harness.mjs';
import { content40, contentOnly, run, noDash, inCircle, XP_35_39 } from './_cap40.mjs';
import { createWorld } from '../../src/sim/index.js';
import { ZONES } from '../../src/data/maps/index.js';
import { spotFree } from '../../src/sim/collision.js';
import { mobStats } from '../../src/data/mobs.js';
import { rollKill } from '../../src/sim/loot.js';
import { createRng } from '../../src/sim/rng.js';
import { KT_MOBS } from '../../src/data/terrace_foes.js';
import { KT_QUESTS, KT_QUEST_ORDER, KT_BOARD, KT_BOUNTIES, KT_NAMED_ROWS, KT_NAMED_BAND, KT_STACKS_XP_BUDGET, ktQuestXp, ktBountyXp, ktBountyGold } from '../../src/data/terrace_quests.js';
import { SS_QUEST_ORDER } from '../../src/data/sealed_stacks.js';
import { CAMPS, CAMP_FOES, NAMED_FOES, PRUNER_LAMPS, STACKS_DOOR } from '../../tools/maps/zone_keepers_terrace.mjs';

const FAMILIES = ['kt_tender', 'kt_watch_lamp', 'kt_knotwolf', 'kt_crossed_off', 'kt_pruner'];
const KINDS = ['named', 'camp', 'gather'];
const CHAIN = [...KT_QUEST_ORDER, ...SS_QUEST_ORDER];
const terraceSpawns = () => content().spawns.filter((s) => s.zone === 'keepers_terrace' && s.mob);

export const tests = [
  {
    name: 'terrace foes: Tenders, watch-lamps, knotwolves, the Crossed-off and the Pruner, levels 35 to 39, on the live curve; constructs and beasts do not run, the Crossed-off run at 15%',
    fn() {
      const C = content();
      for (const id of FAMILIES) {
        const m = C.mobs[id];
        assert(m && m.level[0] >= 35 && m.level[1] <= 39, `${id}: levels ${m && m.level}`);
        const st = mobStats(id, m.level[0]);
        eq(m.hp, st.hp, `${id}: health on the curve`);
        assert(noDash(m.name), `${id}: no dashes`);
      }
      eq(C.mobs.kt_tender.family, 'construct'); eq(C.mobs.kt_tender.flee, null);
      eq(C.mobs.kt_knotwolf.family, 'beast'); eq(C.mobs.kt_knotwolf.flee, null);
      eq(C.mobs.kt_crossed_off.flee, 0.15);
      assert(C.mobs.kt_watch_lamp.stationary, 'a lamp does not walk');
      const mend = C.mobAbilities.kt_watch_lamp ? null : C.mobAbilities.mob_kindle_tender;
      assert(mend && mend.interruptible && mend.targetRule.family === 'construct', 'the lamp mends constructs (break it first, or interrupt it)');
      const word = C.mobAbilities.mob_forget_a_word;
      assert(word.castTime >= 2 && !word.uninterruptible && word.effects.some((e) => e.aura && e.aura.flags.includes('silence')) && word.cooldown >= 8, 'a short silence you can interrupt, not a lock');
      const P = C.mobs.kt_pruner;
      assert(P.elite && P.level[0] === 39 && noDash(P.card) && noDash(P.deathLine), 'the Pruner: elite, 39');
      const cut = C.mobAbilities[P.abilities[0].id];
      eq(cut.telegraph, 'cone'); eq(cut.cooldown, 12);
      // the brief's 9 to 14 s band: the plain foes are the curve's normal kind (no extra health)
      for (const id of ['kt_tender', 'kt_knotwolf']) eq(C.mobs[id].kind, 'normal');
    },
  },
  {
    name: 'terrace camps: a pack of 2 or 3 on every camp spot at its level, every foe walkable and reachable; the Pruner alone on the Crossing Yard`s elite spot between its two lamps',
    fn() {
      const Z = ZONES.keepers_terrace, ok = reachable('keepers_terrace');
      for (const c of CAMPS) {
        const here = Z.spawns.filter((s) => s.group === c.id);
        const want = CAMP_FOES[c.id];
        assert(want, `${c.id}: foes`);
        if (c.elite) { eq(here.filter((s) => s.mob === 'kt_pruner').length, 1, 'the Pruner alone'); continue; }
        eq(here.length, want.length, `${c.id}: ${want.length} foes`);
        assert(want.length >= 2 && want.length <= 3, `${c.id}: a pack of 2 or 3`);
        for (const s of here) { eq(s.level, c.level, `${c.id}: ${s.mob} at the camp's level`); assert(ok(s.x, s.y), `${s.mob} at ${s.x},${s.y} reachable`); }
      }
      const lamps = Z.spawns.filter((s) => s.group === 'kt_camp_cy_elite' && s.mob === 'kt_watch_lamp');
      eq(lamps.length, 2, 'two lamps by the Pruner');
      const pr = Z.spawns.find((s) => s.mob === 'kt_pruner');
      for (const l of lamps) assert(Math.hypot(l.x - pr.x, l.y - pr.y) <= 8, 'within a lamp`s reach of it');
      eq(PRUNER_LAMPS.length, 2);
      // the named foes: tough, reachable, 6+ tiles from every camp and npc
      for (const n of NAMED_FOES) {
        const s = Z.spawns.find((x) => x.mob === n.mob);
        assert(s && (content().mobs[n.mob].traits || []).includes('tough') && ok(s.x, s.y), `${n.mob}`);
        for (const c of Z.camps) assert(Math.hypot(c.x - s.x, c.y - s.y) >= 6, `${n.mob} near ${c.id}`);
      }
    },
  },
  {
    name: 'terrace quests: twelve (nine here, three in the Stacks), givers and turn-ins placed, every foe, item, area and npc they ask for exists and can be reached; XP by the formula; levels 35 to 40; no dashes',
    fn() {
      const C = content();
      eq(CHAIN.length, 12, 'twelve');
      const ok = reachable('keepers_terrace');
      const npcAt = (t) => C.spawns.find((s) => s.npc === t);
      const spawns = terraceSpawns();
      for (const id of CHAIN) {
        const q = C.quests[id];
        assert(q, id);
        assert(q.level >= 35 && q.level <= 40, `${id}: level ${q.level}`);
        eq(q.rewards.xp, ktQuestXp(q.level, Math.round((q.rewards.xp / ktQuestXp(q.level, 1)) * 100) / 100), `${id}: XP by the formula`);
        for (const t of [q.name, ...Object.values(q.text)]) assert(noDash(t), `${id}: no dashes`);
        for (const n of [q.giver, q.turnIn]) assert(npcAt(n), `${id}: ${n} stands somewhere`);
        for (const r of q.rewards.choice) assert(C.items[r], `${id}: reward ${r}`);
        for (const o of q.objectives) {
          if (o.kind === 'kill') {
            assert(C.mobs[o.mob], `${id}: ${o.mob}`);
            if (!q.place) { const hits = spawns.filter((s) => s.mob === o.mob); assert(hits.length >= Math.min(o.count, 1), `${id}: ${o.mob} in the Terrace`); }
          } else if (o.kind === 'collect') {
            const nodes = ZONES.keepers_terrace.nodes.filter((n) => n.item === o.item);
            const mobs = Object.values(C.mobs).filter((m) => (m.loot.table || []).some((e) => e.item === o.item));
            assert(nodes.length >= o.count || mobs.length, `${id}: something gives ${o.item}`);
            for (const n of nodes) assert(ok(n.x, n.y), `${id}: node ${n.id} reachable`);
          } else if (o.kind === 'explore') {
            assert(C.zones[o.zone].areas.some((a) => a.id === o.area), `${id}: area ${o.area}`);
          } else if (o.kind === 'escort') assert(C.npcs[o.npc] && ok(o.from.x, o.from.y) && ok(o.to.x, o.to.y), `${id}: the escort`);
          else if (o.kind === 'deliver' || o.kind === 'talk') assert(npcAt(o.to || o.npc), `${id}: ${o.to || o.npc}`);
        }
      }
      // the ring is rung in order: each chime after the one before
      const q3 = C.quests.kt_hour_by_hour;
      eq(q3.objectives.length, 7);
      q3.objectives.forEach((o, i) => eq(o.after ?? -1, i - 1, `chime ${i + 1} after ${i}`));
      // the Millrace Stile's quest and Mael: #1 from Mael, #12 back to him
      eq(C.quests.kt_roots_part.giver, 'mael'); eq(C.quests.kt_back_to_mael.turnIn, 'mael');
      assert(C.quests.kt_read_nothing_twice.place === 'sealed_stacks' && C.quests.kt_under_the_hour_garden.place === 'sealed_stacks', 'the Stacks quests');
      void STACKS_DOOR;
    },
  },
  {
    name: 'terrace XP: the nine pay 61,920 and the Stacks chain 19,670; with one day of Hollis`s board the stage`s quests pay about 97,930, 70% of the 139,900 from 35 to 40; walked in order with kills at 3/7, 40 on the last hand-in',
    fn() {
      const C = content();
      const zone = KT_QUEST_ORDER.reduce((n, id) => n + C.quests[id].rewards.xp, 0);
      eq(zone, 61920, 'the nine');
      eq(SS_QUEST_ORDER.reduce((n, id) => n + C.quests[id].rewards.xp, 0), KT_STACKS_XP_BUDGET, 'the Stacks chain pays its budget');
      const span = XP_35_39.reduce((n, x) => n + x, 0);
      eq(span, 139900, 'the brief`s 35 to 40');
      const P = content40().progression;
      for (const day of [0, 1]) {
        const w = createWorld({ seed: 2, content: contentOnly('keepers_terrace'), day });
        const posted = w.quests.bountiesToday(day).filter((id) => C.quests[id].bounty.board === 'terrace');
        eq(posted.length, 3, `day ${day}: three dailies`);
        const board = posted.reduce((n, id) => n + C.quests[id].rewards.xp, 0);
        const all = zone + KT_STACKS_XP_BUDGET + board;
        const share = all / span;
        assert(share > 0.68 && share < 0.72, `day ${day}: quests ${(100 * share).toFixed(1)}% of the stage (${all})`);
        let level = 35, xp = 0;
        const gain = (n) => { xp += n; while (level < 40 && xp >= P.xpToNext[level]) { xp -= P.xpToNext[level]; level++; } };
        const take = (id) => { const q = C.quests[id]; assert(level >= q.minLevel, `day ${day}: ${id} at level ${level}, needs ${q.minLevel}`); assert(level <= q.level + 2, `day ${day}: ${id} (level ${q.level}) at ${level}`); gain(q.rewards.xp); gain(Math.round(q.rewards.xp * 3 / 7)); };
        for (const id of CHAIN.slice(0, 4)) take(id);
        for (const id of [...posted].sort((a, b) => C.quests[a].level - C.quests[b].level)) take(id);
        for (const id of ['kt_knots_in_the_path', 'kt_crossed_off', 'kt_path_for_hollis', 'kt_under_the_hour_garden', 'kt_the_pruner', 'kt_whose_list', 'kt_read_nothing_twice', 'kt_back_to_mael']) take(id);
        eq(level, 40, `day ${day}: 40 at the last hand-in (${xp} over)`);
      }
    },
  },
  {
    name: 'Hollis`s board: Hollis keeps it by the board, three pools (named, camp, gather) of two, on the same day clock as the others; each bounty can be done in the Terrace',
    fn() {
      const C = content(), Z = C.zones.keepers_terrace;
      const B = C.bounties.boards.find((b) => b.id === 'terrace');
      const after = C.bounties.boards.slice(C.bounties.boards.indexOf(B) + 1);   // cap 45: Ysolde's board (Lampfall) comes after it; cap 50: Odile's (the Far Margin)
      assert(B && C.bounties.boards.includes(B) && after.every((x) => x.id === 'lampfall' || x.id === 'far_margin'), 'Hollis`s board, after the others (their posting days are unchanged)');
      const [bx, by] = Z.spots.bountyBoard;
      const h = Z.npcs.find((n) => n.npc === B.npc);
      assert(h && Math.hypot(h.x - bx, h.y - by) <= 3, 'Hollis by the board');
      eq(B.requires, 'kt_roots_part');
      const spawns = terraceSpawns();
      B.pools.forEach((pool, k) => {
        eq(pool.length, 2);
        for (const id of pool) {
          const q = C.quests[id];
          assert(q && KT_BOUNTIES[id] && q.bounty.board === 'terrace' && q.bounty.kind === KINDS[k], `${id}: a ${KINDS[k]} bounty`);
          eq(q.rewards.xp, ktBountyXp(q.level)); eq(q.rewards.gold, ktBountyGold(q.level));
          for (const t of Object.values(q.text)) assert(noDash(t), `${id}: no dashes`);
          for (const o of q.objectives) {
            const mobs = o.kind === 'kill' ? [o.mob] : Object.values(C.mobs).filter((m) => (m.loot.table || []).some((e) => e.item === o.item && e.quest === id)).map((m) => m.id);
            assert(mobs.length, `${id}: something gives ${o.item || o.mob}`);
            const hits = spawns.filter((s) => mobs.includes(s.mob) && o.where.some((w) => inCircle(s, w)));
            assert(hits.length >= (KINDS[k] === 'named' ? 1 : 3), `${id}: ${hits.length} targets inside its circles`);
          }
        }
      });
      for (const day of [0, 1, 7]) {
        const w = createWorld({ seed: 4, content: contentOnly('keepers_terrace'), day });
        const t = w.quests.bountiesToday(day).filter((id) => C.quests[id].bounty.board === 'terrace');
        eq(KINDS.map((kd) => t.filter((id) => C.quests[id].bounty.kind === kd).length).join(), '1,1,1', `day ${day}: one of each`);
      }
    },
  },
  {
    name: 'terrace named drops: four magic pieces at ilvl 38, about 1% from the Terrace`s foes of 36 to 40, none elsewhere',
    fn() {
      const C = content();
      eq(KT_NAMED_ROWS.length, 4);
      assert(C.dropRules.named.includes(KT_NAMED_BAND), 'on the drop rules');
      for (const [id] of KT_NAMED_ROWS) { const it = C.items[id]; assert(it && it.level === 38 && it.rarity === 'magic' && noDash(it.name), `${id}: magic, ilvl 38`); }
      const named = new Set(KT_NAMED_BAND.items);
      const count = (template, level, zone) => { const rng = createRng(17); let n = 0; for (let i = 0; i < 3000; i++) n += rollKill({ content: C, rng, questNeeds: () => false }, { template, level, zone }, { level, cls: 'warden' }).items.filter((x) => named.has(x.item)).length; return n; };
      const n = count('kt_knotwolf', 37, 'keepers_terrace');
      assert(n >= 15 && n <= 50, `about 1% (${n} in 3000)`);
      eq(count('kt_knotwolf', 37, 'world'), 0, 'none outside the Terrace');
    },
  },
  {
    name: 'terrace chain: the twelve quests play through with quest commands (accept, explore in order, collect, kill, escort, deliver, delve_enter, turn in), from Elder Mael and back to him (on the cap 40 copy)',
    fn() {
      const C = contentOnly('keepers_terrace');
      const w = createWorld({ seed: 21, content: C });
      const id = w.addPlayer({ name: 'Ann', cls: 'warden', zone: 'keepers_terrace', x: 74, y: 92 });
      const e = w.get(id);
      w.setLevel(id, 35);
      eq(e.level, 35);
      const npc = (t) => w.state.ents.find((x) => x.kind === 'npc' && x.template === t && !x.escort);
      const goTo = (zone, tx, ty) => { e.zone = zone; e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; };
      const at = (t) => { const n = npc(t); assert(n, `npc ${t} spawned`); e.zone = n.zone; e.x = n.x + 8 * 16; e.y = n.y; return n; };
      const kill = (m) => { e.zone = m.zone; e.x = m.x + 8 * 16; e.y = m.y; m.tagger = id; w.internals.combat.kill(m, e); run(w, 1); };
      let copy = null;
      for (const qid of CHAIN) {
        const q = C.quests[qid];
        w.setLevel(id, Math.min(40, Math.max(e.level, q.level, q.requires.level || 0)));   // the quests' own XP is checked by the walk above; here the hero is at each quest's level
        if (copy && e.zone === copy && !q.place) { goTo('keepers_terrace', ...STACKS_DOOR.out); }
        const g = at(q.giver);
        w.enqueue(id, { t: 'quest_accept', quest: qid, npc: g.id });
        run(w, 2);
        assert(e.quests[qid], `${qid}: accepted (${w.quests.status(e, qid)})`);
        // a quest in the Stacks: in by the door in the terrace wall with the real command (src/sim/delve.js)
        if (q.place === 'sealed_stacks') {
          // out of combat first (a teleported test hero can leave a foe behind on its tail)
          for (const m of w.state.ents.filter((x) => x.kind === 'mob' && !x.dead && x.threat && x.threat[id] != null)) w.internals.combat.kill(m, e);
          run(w, 20 * 8);
          goTo('keepers_terrace', ...STACKS_DOOR.out); w.enqueue(id, { t: 'delve_enter', door: 'sealed_stacks' }); const dv = run(w, 3);
          assert(/^sealed_stacks#/.test(e.zone), `${qid}: into a Stacks copy (${e.zone}; ${JSON.stringify(dv.filter((x) => x.id === id && /reject|fail|locked/.test(x.type)))}; level ${e.level})`);
          copy = e.zone;
        }
        const here = q.place === 'sealed_stacks' ? copy : 'keepers_terrace';
        q.objectives.forEach((o, i) => {
          const left = () => e.quests[qid] && e.quests[qid].counts[i] < (o.count || 1);
          const find = (pred) => w.state.ents.find((x) => x.kind === 'mob' && !x.dead && x.zone === here && pred(x));
          if (o.kind === 'kill') {
            for (let k = 0; k < 300 && left(); k++) { const m = find((x) => x.template === o.mob); if (m) kill(m); else run(w, 400); }
          } else if (o.kind === 'collect') {
            const nodes = w.state.ents.filter((x) => x.kind === 'object' && x.node && x.node.item === o.item);
            if (nodes.length) {
              for (let k = 0; k < 80 && left(); k++) { const ob = nodes[k % nodes.length]; goTo(ob.zone, Math.floor(ob.x / 256), Math.floor((ob.y - 1) / 256)); w.enqueue(id, { t: 'interact', id: ob.id }); run(w, 4 + (ob.node.channel || 0) * 20); }
            } else {
              const srcs = Object.entries(C.mobs).filter(([, m]) => (m.loot.table || []).some((x) => x.item === o.item)).map(([mid]) => mid);
              for (let k = 0; k < 400 && left(); k++) { const m = find((x) => srcs.includes(x.template)); if (m) kill(m); else run(w, 400); }
            }
          } else if (o.kind === 'explore') {
            const a = C.zones[o.zone].areas.find((x) => x.id === o.area);
            const cx = a.x + Math.floor(a.w / 2), cy = a.y + Math.floor(a.h / 2);
            let ok = false;
            for (let r = 0; r <= 12 && !ok; r++) for (let dy = -r; dy <= r && !ok; dy++) for (let dx = -r; dx <= r && !ok; dx++) {
              const x = cx + dx, y = cy + dy;
              if (x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h && spotFree(C.zones[o.zone], x, y)) { goTo(o.zone === q.place ? copy : o.zone, x, y); ok = true; }
            }
            assert(ok, `${qid}: a free cell in ${o.area}`);
            w.enqueue(id, { t: 'move', dx: 1, dy: 0 }); run(w, 2); w.enqueue(id, { t: 'stop' }); run(w, 2);
          } else if (o.kind === 'deliver') { const n = at(o.to); w.enqueue(id, { t: 'interact', id: n.id }); run(w, 2); }
          else if (o.kind === 'escort') {
            goTo(o.from.zone, o.from.x + 1, o.from.y); run(w, 10);
            const es = w.state.ents.find((x) => x.kind === 'npc' && x.escort && x.escort.owner === id);
            assert(es, `${qid}: the escort spawned`);
            for (let k = 0; k < 40 && left(); k++) {
              for (const m of w.state.ents.filter((x) => x.kind === 'mob' && !x.dead && x.zone === es.zone && Math.hypot(x.x - es.x, x.y - es.y) < 256 * 12)) { m.tagger = id; w.internals.combat.kill(m, e); }
              goTo(o.to.zone, o.to.x, o.to.y); es.x = e.x + 256; es.y = e.y; run(w, 10);
            }
          }
          assert(!left(), `${qid}: objective ${i} (${o.kind}) done (${JSON.stringify(e.quests[qid])})`);
        });
        assert(e.quests[qid] && e.quests[qid].state === 'ready', `${qid}: ready (${JSON.stringify(e.quests[qid])})`);
        e.bag = e.bag.filter((x) => C.items[(x && x.item) || x] && C.items[(x && x.item) || x].kind === 'quest'); e.pendingLoot = [];
        if (copy && e.zone === copy) goTo('keepers_terrace', ...STACKS_DOOR.out);
        const t = at(q.turnIn);
        w.enqueue(id, { t: 'quest_turnin', quest: qid, npc: t.id, choice: 0 });
        run(w, 2);
        assert(e.questsDone.includes(qid), `${qid}: turned in`);
      }
      eq(e.zone, 'world', 'the last hand-in is in Willowmere');
      eq(e.level, 40, 'level 40');
      void KT_QUESTS; void KT_MOBS;
    },
  },
  {
    name: 'Hour by Hour: the seven chimes count only in order (the third before the second does not count)',
    fn() {
      const C = contentOnly('keepers_terrace');
      const w = createWorld({ seed: 9, content: C });
      const id = w.addPlayer({ name: 'Pim', cls: 'mender', zone: 'keepers_terrace', x: 74, y: 92, level: 36, questsDone: ['kt_roots_part'] });
      const e = w.get(id);
      const g = w.state.ents.find((x) => x.kind === 'npc' && x.template === 'kt_ward');
      e.x = g.x + 128; e.y = g.y;
      w.enqueue(id, { t: 'quest_accept', quest: 'kt_hour_by_hour', npc: g.id }); run(w, 2);
      const ring = (i) => { const a = C.zones.keepers_terrace.areas.find((x) => x.id === `kt_ring_${i + 1}`); e.x = (a.x + 2) * 256 + 128; e.y = (a.y + 4) * 256 - 16; w.enqueue(id, { t: 'move', dx: 1, dy: 0 }); run(w, 2); w.enqueue(id, { t: 'stop' }); run(w, 2); };
      ring(2);
      eq(e.quests.kt_hour_by_hour.counts.join(), '0,0,0,0,0,0,0', 'the third first: nothing');
      for (let i = 0; i < 7; i++) ring(i);
      eq(e.quests.kt_hour_by_hour.counts.join(), '1,1,1,1,1,1,1', 'in order: all seven');
      eq(e.quests.kt_hour_by_hour.state, 'ready');
    },
  },
];
