// The Far Margin's foes, quests, Odile's board and named drops, and the whole zone chain played with quest commands (cap
// 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md sections 1.5, 1.6 and 6.1). The foe families on
// the live curve at 46 to 50, a pack on every camp spot; eleven quests (#1 to #11; #12 is lane s4dun's scriptorium
// chain) whose givers stand somewhere and whose objectives can be done, XP by the formula and the stage's 70% budget;
// the board's three dailies; the 1% named pieces at ilvl 48; and the chain #1 to #11 played through (a "questbot" run:
// accept, explore, ink marks with the real interact, kill, collect copyists' pages, escort, turn in), from Ysolde in
// Lampfall to Odile, the hero 45 to 49. Sim only, on a cap 50 copy of the content (qa/world/_cap50.mjs): nothing here
// needs maxLevel 50 in the shipped progression (lane s4sys raises it).
import { assert, eq, content, reachable } from './_harness.mjs';
import { content50, contentOnly50, run, noDash, inCircle, XP_45_49, at } from './_cap50.mjs';
import { createWorld } from '../../src/sim/index.js';
import { ZONES } from '../../src/data/maps/index.js';
import { spotFree } from '../../src/sim/collision.js';
import { mobStats } from '../../src/data/mobs.js';
import { rollKill } from '../../src/sim/loot.js';
import { createRng } from '../../src/sim/rng.js';
import { FM_QUEST_ORDER, FM_BOUNTIES, FM_NAMED_ROWS, FM_NAMED_BAND, FM_CHAIN_XP_BUDGET, FM_NOTE_OF, FM_ITEMS, FM_QUESTS, fmQuestXp, fmBountyXp, fmBountyGold } from '../../src/data/far_margin.js';
import { FM_MOBS } from '../../src/data/far_margin_foes.js';
import { CAMPS, CAMP_FOES, NAMED_FOES, GATE } from '../../tools/maps/zone_far_margin.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAMILIES = ['fm_eraser', 'fm_salt_gull', 'fm_half_drawn', 'fm_copyist', 'fm_ink_copyist', 'fm_blank_surveyor'];
const KINDS = ['named', 'camp', 'gather'];
const CHAIN = FM_QUEST_ORDER;
const fmSpawns = () => content().spawns.filter((s) => s.zone === 'far_margin' && s.mob);

export const tests = [
  {
    name: 'far margin foes: Erasers, salt gulls, the Half-Drawn, copyists, the Blank Surveyor, levels 46 to 50, on the live curve; Rub Out strips a buff; thrown ink slows; the Surveyor un-inks and calls Erasers; every id is new',
    fn() {
      const C = content();
      for (const id of FAMILIES) {
        const m = C.mobs[id];
        assert(m && m.level[0] >= 46 && m.level[1] <= 50, `${id}: levels ${m && m.level}`);
        eq(m.hp, mobStats(id, m.level[0]).hp, `${id}: health on the curve`);
        assert(noDash(m.name), `${id}: no dashes`);
      }
      for (const id of ['fm_salt_gull', 'fm_copyist', 'fm_half_drawn']) eq(C.mobs[id].kind, 'normal', `${id}: the 9 to 14 s band (no extra health)`);
      eq(C.mobs.fm_eraser.kind, 'caster');
      assert(C.mobAbilities.mob_rub_out.effects.some((f) => f.type === 'dispel' && f.hostile && f.max === 1), 'Rub Out strips one buff');
      assert(C.mobAbilities.mob_ink_throw.castTime >= 2 && C.mobAbilities.mob_ink_throw.effects.some((f) => f.aura && f.aura.duration === 3 && (f.aura.flags || []).includes('slow')), 'thrown ink: a short slow');
      assert(C.mobs.fm_half_drawn.inkCalm, 'the Half-Drawn are calm on inked ground');
      const S = C.mobs.fm_blank_surveyor;
      assert(S.elite && S.level[0] === 49 && S.unInk >= 8 && noDash(S.card) && noDash(S.deathLine), 'the Surveyor: elite, 49, un-inks');
      eq(C.mobAbilities.mob_survey_sweep.telegraph, 'cone', 'the chain swings wide in front, warned');
      assert(C.mobAbilities.mob_survey_call.effects.some((f) => f.type === 'summon' && f.mob === 'fm_eraser'), 'at half he calls Erasers');
      // every Far Margin id is its own (an earlier zone's item of the same name would be overwritten)
      const files = fs.readdirSync(path.join(ROOT, 'src/data')).filter((f) => f.endsWith('.js') && !/^far_margin/.test(f));
      const text = files.map((f) => fs.readFileSync(path.join(ROOT, 'src/data', f), 'utf8')).join('\n');
      for (const id of [...Object.keys(FM_ITEMS), ...Object.keys(FM_MOBS), ...Object.keys(FM_QUESTS), ...Object.keys(FM_BOUNTIES)]) assert(!new RegExp(`['"]${id}['"]`).test(text), `${id} already exists elsewhere`);
    },
  },
  {
    name: 'far margin quests: eleven here (#12 is the scriptorium chain), givers and turn-ins placed, every foe, item, area, mark and npc they ask for exists and can be reached; XP by the formula; levels 45 to 49; no dashes',
    fn() {
      const C = content();
      eq(CHAIN.length, 11);
      const ok = reachable('far_margin');
      const npcAt = (t) => C.spawns.find((s) => s.npc === t);
      const spawns = fmSpawns();
      const noteMarks = Object.fromEntries(Object.entries(FM_NOTE_OF).map(([m, i]) => [i, m]));
      for (const id of CHAIN) {
        const q = C.quests[id];
        assert(q && q.level >= 45 && q.level <= 49, `${id}: level ${q && q.level}`);
        eq(q.rewards.xp, fmQuestXp(q.level, Math.round((q.rewards.xp / fmQuestXp(q.level, 1)) * 100) / 100), `${id}: XP by the formula`);
        for (const t of [q.name, ...Object.values(q.text)]) assert(noDash(t), `${id}: no dashes`);
        for (const n of [q.giver, q.turnIn]) assert(npcAt(n), `${id}: ${n} stands somewhere`);
        for (const r of q.rewards.choice) assert(C.items[r] && C.items[r].reqLevel <= q.level + 1, `${id}: reward ${r}`);
        for (const o of q.objectives) {
          if (o.kind === 'kill') assert(C.mobs[o.mob] && spawns.some((s) => s.mob === o.mob), `${id}: ${o.mob} in the Far Margin`);
          else if (o.kind === 'collect') {
            const mark = noteMarks[o.item];
            const mobs = Object.values(C.mobs).filter((m) => (m.loot.table || []).some((e) => e.item === o.item));
            assert(mark || mobs.length, `${id}: something gives ${o.item}`);
            if (mark) assert(C.inkQuests.some((x) => x.mark === mark && x.item === o.item) && ZONES.far_margin.marks.some((m) => m.id === mark), `${id}: ${mark}`);
            else assert(spawns.some((s) => mobs.some((m) => m.id === s.mob)), `${id}: droppers of ${o.item} stand here`);
          } else if (o.kind === 'explore') assert(C.zones[o.zone].areas.some((a) => a.id === o.area), `${id}: area ${o.area}`);
          else if (o.kind === 'escort') assert(C.npcs[o.npc] && ok(o.from.x, o.from.y) && ok(o.to.x, o.to.y), `${id}: the escort`);
        }
      }
      eq(C.quests.fm_over_the_ridge.giver, 'lf_ysolde', '#1 from Ysolde in Lampfall');
      eq(C.quests.fm_over_the_ridge.requires.quests.join(), 'lf_the_next_ridge', 'after Lampfall`s last');
      assert(C.quests.fm_first_ink.objectives.some((o) => o.item === FM_NOTE_OF.fm_mark_pans_w), '#3 First Ink inks the Salt Pans');
      eq(C.quests.fm_three_marks_west.objectives.filter((o) => /^fm_note_reach_/.test(o.item)).length, 3, '#5 three marks in the Reach');
    },
  },
  {
    name: 'far margin XP: the eleven pay 98,270; with one day of Odile`s board and the 21,000 left for the scriptorium chain, the stage`s quests pay about 70% of the 206,470 from 45 to 50; walked in order with kills at 3/7, 49 at the zone`s end and 50 on the chain',
    fn() {
      const C = content();
      const zone = CHAIN.reduce((n, id) => n + C.quests[id].rewards.xp, 0);
      eq(zone, 98270, 'the eleven');
      const span = XP_45_49.reduce((n, x) => n + x, 0);
      eq(span, 206470, 'the brief`s 45 to 50');
      const P = content50().progression;
      for (const day of [0, 1, 2]) {
        const w = createWorld({ seed: 2, content: contentOnly50('far_margin'), day });
        const posted = w.quests.bountiesToday(day).filter((id) => C.quests[id].bounty.board === 'far_margin');
        eq(posted.length, 3, `day ${day}: three dailies`);
        const all = zone + FM_CHAIN_XP_BUDGET + posted.reduce((n, id) => n + C.quests[id].rewards.xp, 0);
        assert(all / span > 0.68 && all / span < 0.73, `day ${day}: ${(100 * all / span).toFixed(1)}%`);
        let level = 45, xp = 0;
        const gain = (n) => { xp += n; while (level < 50 && xp >= P.xpToNext[level]) { xp -= P.xpToNext[level]; level++; } };
        const take = (id) => { const q = C.quests[id]; assert(level >= q.minLevel && level <= q.level + 2, `day ${day}: ${id} (${q.level}) at ${level}`); gain(q.rewards.xp); gain(Math.round(q.rewards.xp * 3 / 7)); };
        for (const id of CHAIN.slice(0, 4)) take(id);
        for (const id of [...posted].sort((a, b) => C.quests[a].level - C.quests[b].level)) take(id);   // the board opens with #1
        for (const id of CHAIN.slice(4)) take(id);
        eq(level, 49, `day ${day}: 49 when the zone is done`);
        gain(FM_CHAIN_XP_BUDGET); gain(Math.round(FM_CHAIN_XP_BUDGET * 3 / 7));
        eq(level, 50, `day ${day}: 50 on the scriptorium chain (${xp} over)`);
      }
    },
  },
  {
    name: 'Odile`s board: she stands by it, three pools (named, camp, gather) of two, on the same day clock; each bounty can be done in the Far Margin; posted after the other boards',
    fn() {
      const C = content(), Z = C.zones.far_margin;
      const B = C.bounties.boards.find((b) => b.id === 'far_margin');
      assert(B && B === C.bounties.boards[C.bounties.boards.length - 1], 'after the others');
      const [bx, by] = Z.spots.bountyBoard, y = Z.npcs.find((n) => n.npc === B.npc);
      assert(y && Math.hypot(y.x - bx, y.y - by) <= 3, 'Odile by the board');
      const spawns = fmSpawns();
      B.pools.forEach((pool, k) => {
        for (const id of pool) {
          const q = C.quests[id];
          assert(q && FM_BOUNTIES[id] && q.bounty.kind === KINDS[k], `${id}: ${KINDS[k]}`);
          eq(q.rewards.xp, fmBountyXp(q.level)); eq(q.rewards.gold, fmBountyGold(q.level));
          for (const t of Object.values(q.text)) assert(noDash(t), `${id}: no dashes`);
          for (const o of q.objectives) {
            const mobs = o.kind === 'kill' ? [o.mob] : Object.values(C.mobs).filter((m) => (m.loot.table || []).some((e) => e.item === o.item && e.quest === id)).map((m) => m.id);
            const hits = spawns.filter((s) => mobs.includes(s.mob) && o.where.some((w) => inCircle(s, w)));
            assert(hits.length >= (KINDS[k] === 'named' ? 1 : 3), `${id}: ${hits.length} targets in its circles`);
          }
        }
      });
      for (const n of NAMED_FOES) { const s = Z.spawns.find((x) => x.mob === n.mob); assert(s && (C.mobs[n.mob].traits || []).includes('tough'), n.mob); for (const c of CAMPS) assert(Math.hypot(c.x - s.x, c.y - s.y) >= 6, `${n.mob} near ${c.id}`); }
      for (const day of [0, 1, 7]) {
        const w = createWorld({ seed: 4, content: contentOnly50('far_margin'), day });
        const t = w.quests.bountiesToday(day).filter((id) => C.quests[id].bounty.board === 'far_margin');
        eq(KINDS.map((kd) => t.filter((id) => C.quests[id].bounty.kind === kd).length).join(), '1,1,1', `day ${day}`);
      }
    },
  },
  {
    name: 'far margin named drops: four magic pieces at ilvl 48, about 1% from the Far Margin`s foes, none elsewhere',
    fn() {
      const C = content();
      assert(C.dropRules.named.includes(FM_NAMED_BAND));
      for (const [id] of FM_NAMED_ROWS) { const it = C.items[id]; assert(it && it.level === 48 && it.rarity === 'magic' && noDash(it.name), id); }
      const named = new Set(FM_NAMED_BAND.items);
      const count = (zone) => { const rng = createRng(17); let n = 0; for (let i = 0; i < 3000; i++) n += rollKill({ content: C, rng, questNeeds: () => false }, { template: 'fm_salt_gull', level: 47, zone }, { level: 47, cls: 'warden' }).items.filter((x) => named.has(x.item)).length; return n; };
      const n = count('far_margin');
      assert(n >= 15 && n <= 50, `about 1% (${n} in 3000)`);
      eq(count('world'), 0, 'none outside the Far Margin');
    },
  },
  {
    name: 'far margin chain (questbot): the eleven quests play through with quest commands (accept, explore, ink marks, kill, collect pages, escort, turn in), Ysolde to Odile, the hero 45 to 49',
    fn() {
      const C = contentOnly50('far_margin');
      const w = createWorld({ seed: 21, content: C });
      const id = w.addPlayer({ name: 'Ann', cls: 'warden', zone: 'far_margin', x: GATE.arrive[0], y: GATE.arrive[1] });
      const e = w.get(id);
      w.setLevel(id, 45);
      e.questsDone = [...(e.questsDone || []), 'lf_the_next_ridge'];       // Lampfall done
      const npc = (t) => w.state.ents.find((x) => x.kind === 'npc' && x.template === t && !x.escort);
      const goTo = (zone, tx, ty) => { e.zone = zone; at(e, tx, ty); };
      const near = (t) => { const n = npc(t); assert(n, `npc ${t}`); e.zone = n.zone; e.x = n.x + 8 * 16; e.y = n.y; return n; };
      const kill = (m) => { e.zone = m.zone; e.x = m.x + 8 * 16; e.y = m.y; m.tagger = id; w.internals.combat.kill(m, e); run(w, 1); };
      const calm = () => { for (const m of w.state.ents.filter((x) => x.kind === 'mob' && !x.dead && x.threat && x.threat[id] != null)) w.internals.combat.kill(m, e); run(w, 4); };
      const noteMarks = Object.fromEntries(Object.entries(FM_NOTE_OF).map(([m, i]) => [i, m]));
      const levels = [];
      for (const qid of CHAIN) {
        const q = C.quests[qid];
        w.setLevel(id, Math.min(50, Math.max(e.level, q.level, q.requires.level || 0)));   // the quests' own XP is the walk above; here the hero is at each quest's level
        const g = near(q.giver);
        w.enqueue(id, { t: 'quest_accept', quest: qid, npc: g.id });
        run(w, 2);
        assert(e.quests[qid], `${qid}: accepted (${w.quests.status(e, qid)})`);
        q.objectives.forEach((o, i) => {
          const left = () => e.quests[qid] && e.quests[qid].counts[i] < (o.count || 1);
          const find = (pred) => w.state.ents.find((x) => x.kind === 'mob' && !x.dead && x.zone === 'far_margin' && pred(x));
          if (o.kind === 'kill') {
            for (let k = 0; k < 300 && left(); k++) { const m = find((x) => x.template === o.mob); if (m) kill(m); else run(w, 400); }
          } else if (o.kind === 'collect' && noteMarks[o.item]) {
            // ink the mark with the real interact (3 s), standing on its use cell
            const ob = w.state.ents.find((x) => x.kind === 'object' && x.node && x.node.mark === noteMarks[o.item]);
            assert(ob, `${qid}: the mark object for ${o.item}`);
            for (let k = 0; k < 4 && left(); k++) { calm(); e.zone = ob.zone; e.x = ob.x; e.y = ob.y; w.enqueue(id, { t: 'interact', id: ob.id }); run(w, 66); }
          } else if (o.kind === 'collect') {
            const droppers = Object.values(C.mobs).filter((m) => (m.loot.table || []).some((x) => x.item === o.item)).map((m) => m.id);
            for (let k = 0; k < 300 && left(); k++) { const m = find((x) => droppers.includes(x.template)); if (m) kill(m); else run(w, 400); }
          } else if (o.kind === 'explore') {
            const Z = C.zones[o.zone], a = Z.areas.find((x) => x.id === o.area);
            const cx = a.x + Math.floor(a.w / 2), cy = a.y + Math.floor(a.h / 2);
            let ok = false;
            for (let r = 0; r <= 14 && !ok; r++) for (let dy = -r; dy <= r && !ok; dy++) for (let dx = -r; dx <= r && !ok; dx++) {
              const x = cx + dx, y = cy + dy;
              if (x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h && spotFree(Z, x, y)) { goTo(o.zone, x, y); ok = true; }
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
        const t = near(q.turnIn);
        w.enqueue(id, { t: 'quest_turnin', quest: qid, npc: t.id, choice: 0 });
        run(w, 2);
        assert(e.questsDone.includes(qid), `${qid}: turned in`);
        levels.push(e.level);
      }
      eq(levels[0], 45, `the first quest at 45 (${levels.join()})`);
      assert(e.level >= 49, `49 by the zone's end (${e.level})`);
      // the quests asked for six marks; the hero inked them with the real interact
      for (const m of ['fm_mark_pans_w', 'fm_mark_reach_s', 'fm_mark_reach_m', 'fm_mark_reach_n', 'fm_mark_hamlet', 'fm_mark_shingle_n', 'fm_mark_head_w']) assert((e.margin || []).includes(m), `inked ${m}`);
    },
  },
];
