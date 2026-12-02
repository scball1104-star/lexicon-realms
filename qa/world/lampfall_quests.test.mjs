// Lampfall's foes, quests, Ysolde's board and named drops, and the whole stage played with quest commands (cap 45, stage
// 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md sections 1.5, 1.6 and 4). The foe families on the live curve,
// a pack of 2 or 3 on every camp spot at its level, the Snuffer alone between his two lamps; twelve quests whose givers
// stand somewhere and whose objectives can be done, XP by the formula and the stage's 70% budget; the board's three
// dailies; the 1% named pieces at ilvl 43; and the chain #1 to #12 played through (a "questbot" run: accept, explore,
// relight, collect, kill, escort, delve_enter, turn in), from Odo under the Watchtower to Ysolde, the hero 40 to 45.
// Sim only, on a cap 45 copy of the content (qa/world/_cap45.mjs).
import { assert, eq, content, reachable } from './_harness.mjs';
import { content45, contentOnly45, run, noDash, inCircle, XP_40_44 } from './_cap45.mjs';
import { createWorld } from '../../src/sim/index.js';
import { ZONES } from '../../src/data/maps/index.js';
import { spotFree } from '../../src/sim/collision.js';
import { mobStats } from '../../src/data/mobs.js';
import { rollKill } from '../../src/sim/loot.js';
import { createRng } from '../../src/sim/rng.js';
import { LF_QUEST_ORDER, LF_BOUNTIES, LF_NAMED_ROWS, LF_NAMED_BAND, LF_MINE_XP_BUDGET, LF_ROAD_LAMPS, lfQuestXp, lfBountyXp, lfBountyGold } from '../../src/data/lampfall_quests.js';
import { LB_QUEST_ORDER } from '../../src/data/lampblack_mine.js';
import { CAMPS, CAMP_FOES, NAMED_FOES, MINE_DOOR, LAMPS } from '../../tools/maps/zone_lampfall.mjs';

const FAMILIES = ['lf_dusk_hound', 'lf_unlisted', 'lf_scraper', 'lf_soot_thrower', 'lf_the_snuffer'];
const KINDS = ['named', 'camp', 'gather'];
const CHAIN = ['lf_over_the_wall', 'lf_keep_it_lit', 'lf_hounds_in_the_dark', 'lf_black_on_the_glass', 'lf_the_unlisted_houses', 'lf_nobody_answers',
  'lf_scrapers', 'lf_carry_a_light', 'lf_down_the_adit', 'lf_the_wick_eater', 'lf_the_snuffer', 'lf_the_next_ridge'];
const lfSpawns = () => content().spawns.filter((s) => s.zone === 'lampfall' && s.mob);

export const tests = [
  {
    name: 'lampfall foes: dusk hounds, the Unlisted, scrapers, soot throwers, the Snuffer, levels 41 to 44, on the live curve; the Unlisted snuff lamps and pass the ring, run at 15%; hounds do not run',
    fn() {
      const C = content();
      for (const id of FAMILIES) {
        const m = C.mobs[id];
        assert(m && m.level[0] >= 41 && m.level[1] <= 44, `${id}: levels ${m && m.level}`);
        eq(m.hp, mobStats(id, m.level[0]).hp, `${id}: health on the curve`);
        assert(noDash(m.name), `${id}: no dashes`);
      }
      for (const id of ['lf_dusk_hound', 'lf_scraper']) eq(C.mobs[id].kind, 'normal', `${id}: the 9 to 14 s band (no extra health)`);
      eq(C.mobs.lf_dusk_hound.flee, null); eq(C.mobs.lf_unlisted.flee, 0.15);
      assert(C.mobs.lf_unlisted.snuffs && C.mobs.lf_unlisted.lampProof, 'the Unlisted snuff lamps and the ring does not keep them out');
      const soot = C.mobAbilities.mob_soot_throw;
      assert(soot.castTime >= 2 && soot.effects.some((e) => e.aura && e.aura.id === 'lf_soot_blind' && e.aura.duration === 3), 'soot in the eyes: a 2 s cast, a 3 s blind');
      const S = C.mobs.lf_the_snuffer;
      assert(S.elite && S.level[0] === 44 && S.snuffRadius >= 8 && noDash(S.card) && noDash(S.deathLine), 'the Snuffer: elite, 44, puts lamps out');
      eq(C.mobAbilities[S.abilities[0].id].telegraph, 'cone', 'the pole swings wide in front, warned');
    },
  },
  {
    name: 'lampfall camps: a pack of 2 or 3 on every camp spot at its level, reachable, in the dark; the Snuffer alone on the Ridge between two lamps; the named foes tough and apart',
    fn() {
      const Z = ZONES.lampfall, ok = reachable('lampfall');
      for (const c of CAMPS) {
        const here = Z.spawns.filter((s) => s.group === c.id), want = CAMP_FOES[c.id];
        assert(want, `${c.id}: foes`);
        if (c.elite) { eq(here.length, 1, 'the Snuffer alone'); continue; }
        eq(here.length, want.length); assert(want.length >= 2 && want.length <= 3, `${c.id}: 2 or 3`);
        for (const s of here) { eq(s.level, c.level); assert(ok(s.x, s.y), `${s.mob} at ${s.x},${s.y}`); }
      }
      const sn = Z.spawns.find((s) => s.mob === 'lf_the_snuffer');
      eq(LAMPS.filter((l) => /snuffer/.test(l.id) && Math.hypot(l.x - sn.x, l.y - sn.y) <= 8).length, 2, 'two lamps by the Snuffer');
      for (const n of NAMED_FOES) {
        const s = Z.spawns.find((x) => x.mob === n.mob);
        assert(s && (content().mobs[n.mob].traits || []).includes('tough') && ok(s.x, s.y), n.mob);
        for (const c of Z.camps) assert(Math.hypot(c.x - s.x, c.y - s.y) >= 6, `${n.mob} near ${c.id}`);
      }
    },
  },
  {
    name: 'lampfall quests: twelve (ten here, two in the Lampblack Mine), givers and turn-ins placed, every foe, item, area and npc they ask for exists and can be reached; XP by the formula; levels 40 to 45; no dashes',
    fn() {
      const C = content();
      eq(CHAIN.length, 12); eq([...LF_QUEST_ORDER, ...LB_QUEST_ORDER].sort().join(), [...CHAIN].sort().join(), 'the chain is the two files` quests');
      const ok = reachable('lampfall');
      const npcAt = (t) => C.spawns.find((s) => s.npc === t);
      const spawns = lfSpawns();
      for (const id of CHAIN) {
        const q = C.quests[id];
        assert(q && q.level >= 40 && q.level <= 45, `${id}: level ${q && q.level}`);
        eq(q.rewards.xp, lfQuestXp(q.level, Math.round((q.rewards.xp / lfQuestXp(q.level, 1)) * 100) / 100), `${id}: XP by the formula`);
        for (const t of [q.name, ...Object.values(q.text)]) assert(noDash(t), `${id}: no dashes`);
        for (const n of [q.giver, q.turnIn]) assert(npcAt(n), `${id}: ${n} stands somewhere`);
        for (const r of q.rewards.choice) assert(C.items[r], `${id}: reward ${r}`);
        for (const o of q.objectives) {
          if (o.kind === 'kill') { assert(C.mobs[o.mob], `${id}: ${o.mob}`); if (!q.place) assert(spawns.some((s) => s.mob === o.mob), `${id}: ${o.mob} in Lampfall`); }
          else if (o.kind === 'collect') {
            const nodes = ZONES.lampfall.nodes.filter((n) => n.item === o.item);
            const mobs = Object.values(C.mobs).filter((m) => (m.loot.table || []).some((e) => e.item === o.item));
            const relight = (C.lampQuests || []).some((x) => x.item === o.item);
            assert(nodes.length >= o.count || mobs.length || relight, `${id}: something gives ${o.item}`);
            for (const n of nodes) assert(ok(n.x, n.y), `${id}: node ${n.id}`);
          } else if (o.kind === 'explore') assert(C.zones[o.zone].areas.some((a) => a.id === o.area), `${id}: area ${o.area}`);
          else if (o.kind === 'escort') assert(C.npcs[o.npc] && ok(o.from.x, o.from.y) && ok(o.to.x, o.to.y), `${id}: the escort`);
        }
      }
      eq(C.quests.lf_over_the_wall.giver, 'odo', '#1 from Odo under the Watchtower');
      assert(C.quests.lf_down_the_adit.place === 'lampblack_mine' && C.quests.lf_the_wick_eater.place === 'lampblack_mine', 'the mine quests');
      eq(C.lampQuests.find((x) => x.quest === 'lf_keep_it_lit').lamps.join(), LF_ROAD_LAMPS.join(), 'Keep It Lit counts the road lamps');
    },
  },
  {
    name: 'lampfall XP: the ten pay 82,260 and the mine 19,740; with one day of Ysolde`s board the stage`s quests pay about 70% of the 171,580 from 40 to 45; walked in order with kills at 3/7, 45 on the last hand-in',
    fn() {
      const C = content();
      const zone = LF_QUEST_ORDER.reduce((n, id) => n + C.quests[id].rewards.xp, 0);
      eq(zone, 82260, 'the ten');
      eq(LB_QUEST_ORDER.reduce((n, id) => n + C.quests[id].rewards.xp, 0), LF_MINE_XP_BUDGET, 'the mine chain');
      const span = XP_40_44.reduce((n, x) => n + x, 0);
      eq(span, 171580, 'the brief`s 40 to 45');
      const P = content45().progression;
      for (const day of [0, 1]) {
        const w = createWorld({ seed: 2, content: contentOnly45('lampfall'), day });
        const posted = w.quests.bountiesToday(day).filter((id) => C.quests[id].bounty.board === 'lampfall');
        eq(posted.length, 3, `day ${day}: three dailies`);
        const all = zone + LF_MINE_XP_BUDGET + posted.reduce((n, id) => n + C.quests[id].rewards.xp, 0);
        assert(all / span > 0.68 && all / span < 0.73, `day ${day}: ${(100 * all / span).toFixed(1)}%`);
        let level = 40, xp = 0;
        const gain = (n) => { xp += n; while (level < 45 && xp >= P.xpToNext[level]) { xp -= P.xpToNext[level]; level++; } };
        const take = (id) => { const q = C.quests[id]; assert(level >= q.minLevel && level <= q.level + 2, `day ${day}: ${id} (${q.level}) at ${level}`); gain(q.rewards.xp); gain(Math.round(q.rewards.xp * 3 / 7)); };
        for (const id of CHAIN.slice(0, 3)) take(id);
        for (const id of [...posted].sort((a, b) => C.quests[a].level - C.quests[b].level)) take(id);   // the board opens with #1
        for (const id of CHAIN.slice(3)) take(id);
        eq(level, 45, `day ${day}: 45 at the last hand-in (${xp} over)`);
      }
    },
  },
  {
    name: 'Ysolde`s board: she stands by it, three pools (named, camp, gather) of two, on the same day clock; each bounty can be done in Lampfall; posted after the other boards',
    fn() {
      const C = content(), Z = C.zones.lampfall;
      const B = C.bounties.boards.find((b) => b.id === 'lampfall');
      const after = C.bounties.boards.filter((x) => x.id !== 'far_margin');   // cap 50: Odile's board (the Far Margin) comes after Ysolde's
      assert(B && B === after[after.length - 1], 'after the others');
      const [bx, by] = Z.spots.bountyBoard, y = Z.npcs.find((n) => n.npc === B.npc);
      assert(y && Math.hypot(y.x - bx, y.y - by) <= 3, 'Ysolde by the board');
      const spawns = lfSpawns();
      B.pools.forEach((pool, k) => {
        for (const id of pool) {
          const q = C.quests[id];
          assert(q && LF_BOUNTIES[id] && q.bounty.kind === KINDS[k], `${id}: ${KINDS[k]}`);
          eq(q.rewards.xp, lfBountyXp(q.level)); eq(q.rewards.gold, lfBountyGold(q.level));
          for (const t of Object.values(q.text)) assert(noDash(t), `${id}: no dashes`);
          for (const o of q.objectives) {
            const mobs = o.kind === 'kill' ? [o.mob] : Object.values(C.mobs).filter((m) => (m.loot.table || []).some((e) => e.item === o.item && e.quest === id)).map((m) => m.id);
            const hits = spawns.filter((s) => mobs.includes(s.mob) && o.where.some((w) => inCircle(s, w)));
            assert(hits.length >= (KINDS[k] === 'named' ? 1 : 3), `${id}: ${hits.length} targets in its circles`);
          }
        }
      });
      for (const day of [0, 1, 7]) {
        const w = createWorld({ seed: 4, content: contentOnly45('lampfall'), day });
        const t = w.quests.bountiesToday(day).filter((id) => C.quests[id].bounty.board === 'lampfall');
        eq(KINDS.map((kd) => t.filter((id) => C.quests[id].bounty.kind === kd).length).join(), '1,1,1', `day ${day}`);
      }
    },
  },
  {
    name: 'lampfall named drops: four magic pieces at ilvl 43, about 1% from Lampfall`s foes, none elsewhere',
    fn() {
      const C = content();
      assert(C.dropRules.named.includes(LF_NAMED_BAND));
      for (const [id] of LF_NAMED_ROWS) { const it = C.items[id]; assert(it && it.level === 43 && it.rarity === 'magic' && noDash(it.name), id); }
      const named = new Set(LF_NAMED_BAND.items);
      const count = (zone) => { const rng = createRng(17); let n = 0; for (let i = 0; i < 3000; i++) n += rollKill({ content: C, rng, questNeeds: () => false }, { template: 'lf_dusk_hound', level: 42, zone }, { level: 42, cls: 'warden' }).items.filter((x) => named.has(x.item)).length; return n; };
      const n = count('lampfall');
      assert(n >= 15 && n <= 50, `about 1% (${n} in 3000)`);
      eq(count('world'), 0, 'none outside Lampfall');
    },
  },
  {
    name: 'lampfall chain (questbot): the twelve quests play through with quest commands (accept, explore, relight five road lamps, collect, kill, escort, delve_enter, turn in), Odo to Ysolde, the hero 40 to 45',
    fn() {
      const C = contentOnly45('lampfall');
      const w = createWorld({ seed: 21, content: C });
      const id = w.addPlayer({ name: 'Ann', cls: 'warden', zone: 'lampfall', x: 71, y: 92 });
      const e = w.get(id);
      w.setLevel(id, 40);
      const npc = (t) => w.state.ents.find((x) => x.kind === 'npc' && x.template === t && !x.escort);
      const goTo = (zone, tx, ty) => { e.zone = zone; e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; };
      const at = (t) => { const n = npc(t); assert(n, `npc ${t}`); e.zone = n.zone; e.x = n.x + 8 * 16; e.y = n.y; return n; };
      const kill = (m) => { e.zone = m.zone; e.x = m.x + 8 * 16; e.y = m.y; m.tagger = id; w.internals.combat.kill(m, e); run(w, 1); };
      const calm = () => { for (const m of w.state.ents.filter((x) => x.kind === 'mob' && !x.dead && x.threat && x.threat[id] != null)) w.internals.combat.kill(m, e); run(w, 20 * 8); };
      let copy = null;
      const levels = [];
      for (const qid of CHAIN) {
        const q = C.quests[qid];
        w.setLevel(id, Math.min(45, Math.max(e.level, q.level, q.requires.level || 0)));   // the quests' own XP is the walk above; here the hero is at each quest's level
        if (copy && e.zone === copy && !q.place) goTo('lampfall', ...MINE_DOOR.out);
        const g = at(q.giver);
        w.enqueue(id, { t: 'quest_accept', quest: qid, npc: g.id });
        run(w, 2);
        assert(e.quests[qid], `${qid}: accepted (${w.quests.status(e, qid)})`);
        if (q.place === 'lampblack_mine') {
          goTo('lampfall', ...MINE_DOOR.out);
          for (const m of w.state.ents.filter((x) => x.kind === 'mob' && !x.dead && x.zone === 'lampfall' && (Math.hypot(x.x - e.x, x.y - e.y) < 256 * 16 || (x.threat && x.threat[id] != null)))) w.internals.combat.kill(m, e);   // the Cut's camps see far in the dark
          run(w, 20 * 7);
          w.enqueue(id, { t: 'delve_enter', door: 'lampblack_mine' }); const dv = run(w, 3);
          assert(/^lampblack_mine#/.test(e.zone), `${qid}: into a mine copy (${e.zone}; ${JSON.stringify(dv.filter((x) => x.id === id || x.src === id).map((x) => x.type + ':' + (x.reason || '')))})`);
          copy = e.zone;
        }
        const here = q.place === 'lampblack_mine' ? copy : 'lampfall';
        q.objectives.forEach((o, i) => {
          const left = () => e.quests[qid] && e.quests[qid].counts[i] < (o.count || 1);
          const find = (pred) => w.state.ents.find((x) => x.kind === 'mob' && !x.dead && x.zone === here && pred(x));
          if (o.kind === 'kill') {
            for (let k = 0; k < 300 && left(); k++) { const m = find((x) => x.template === o.mob); if (m) kill(m); else run(w, 400); }
          } else if (o.kind === 'collect' && (C.lampQuests || []).some((x) => x.item === o.item)) {
            // Keep It Lit: relight dark road lamps with the real interact (2 s each)
            const lq = C.lampQuests.find((x) => x.item === o.item);
            for (let k = 0; k < 40 && left(); k++) {
              const ob = w.state.ents.find((x) => x.kind === 'object' && x.node && x.node.lamp && lq.lamps.includes(x.node.lamp) && !x.dead);
              if (!ob) { run(w, 400); continue; }
              const l = LAMPS.find((x) => x.id === ob.node.lamp);
              const spot = [Math.floor(ob.x / 256), Math.floor((ob.y - 1) / 256)];   // the lamp's use spot, beside the cairn
              calm(); goTo('lampfall', ...spot);
              w.enqueue(id, { t: 'interact', id: ob.id }); run(w, 50);
            }
          } else if (o.kind === 'collect') {
            const nodes = w.state.ents.filter((x) => x.kind === 'object' && x.node && x.node.item === o.item);
            assert(nodes.length, `${qid}: nodes for ${o.item}`);
            for (let k = 0; k < 80 && left(); k++) { const ob = nodes[k % nodes.length]; goTo(ob.zone, Math.floor(ob.x / 256), Math.floor((ob.y - 1) / 256)); w.enqueue(id, { t: 'interact', id: ob.id }); run(w, 4 + (ob.node.channel || 0) * 20); }
          } else if (o.kind === 'explore') {
            const Z = C.zones[o.zone], a = Z.areas.find((x) => x.id === o.area);
            const cx = a.x + Math.floor(a.w / 2), cy = a.y + Math.floor(a.h / 2);
            let ok = false;
            for (let r = 0; r <= 14 && !ok; r++) for (let dy = -r; dy <= r && !ok; dy++) for (let dx = -r; dx <= r && !ok; dx++) {
              const x = cx + dx, y = cy + dy;
              if (x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h && spotFree(Z, x, y)) { goTo(o.zone === q.place ? copy : o.zone, x, y); ok = true; }
            }
            assert(ok, `${qid}: a free cell in ${o.area}`);
            w.enqueue(id, { t: 'move', dx: 1, dy: 0 }); run(w, 2); w.enqueue(id, { t: 'stop' }); run(w, 2);
          } else if (o.kind === 'escort') {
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
        assert(e.quests[qid] && e.quests[qid].state === 'ready', `${qid}: ready`);
        e.bag = e.bag.filter((x) => C.items[(x && x.item) || x] && C.items[(x && x.item) || x].kind === 'quest'); e.pendingLoot = [];
        if (copy && e.zone === copy) goTo('lampfall', ...MINE_DOOR.out);
        const t = at(q.turnIn);
        w.enqueue(id, { t: 'quest_turnin', quest: qid, npc: t.id, choice: 0 });
        run(w, 2);
        assert(e.questsDone.includes(qid), `${qid}: turned in`);
        levels.push(e.level);
      }
      eq(e.level, 45, 'level 45');
      assert(levels[0] === 40, `the first quest at 40 (${levels.join()})`);
    },
  },
];
