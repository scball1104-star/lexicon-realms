// Moor Scarab Shell (lane scarab, q_scarab_shell): Leatherwork's Mist-Scale Coif (skill 68) and Mist-Scale Hauberk (76)
// need it, and before this lane nothing dropped it. The level 14 Moor Scarab on the Gorse Heath now drops it (a loot
// table row from level 14, chance 0.4), and plain Scarab Shell stays its junk. Also: every recipe reagent has a source.
import { assert, eq } from './_fixtures.mjs';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { createRng } from '../../src/sim/rng.js';
import { rollKill } from '../../src/sim/loot.js';

let _C = null;
const content = () => _C || (_C = buildContent());
const run = (w, n) => { const all = []; for (let i = 0; i < n; i++) all.push(...w.step()); return all; };
const count = (p, item) => [...(p.bag || []), ...(p.gbag || []), ...(p.pendingLoot || [])].filter((s) => s.item === item).reduce((n, s) => n + s.qty, 0);
const npc = (w, t) => w.state.ents.find((e) => e.kind === 'npc' && e.template === t);
const standBy = (p, e) => { p.zone = e.zone; p.x = e.x - 10 * 16; p.y = e.y; };

/** Kills of `n` drops of one foe, for a hero of `heroLevel`: how many of each item. */
function rolls(template, mobLevel, heroLevel, n, seed = 7) {
  const C = content(), rng = createRng(seed), got = {};
  for (let i = 0; i < n; i++) {
    const d = rollKill({ content: C, rng, questNeeds: () => false }, { template, level: mobLevel }, { level: heroLevel, cls: 'wayfinder' });
    for (const it of d.items) got[it.item] = (got[it.item] || 0) + it.qty;
  }
  return got;
}

export const tests = [
  {
    name: 'data: the level 14 Moor Scarab drops Moor Scarab Shell (no quest gate, from level 14); the camp stands on the Gorse Heath',
    fn() {
      const C = content(), t = C.mobs.moss_scarab;
      const row = t.loot.table.find((e) => e.item === 'moor_scarab_shell');
      assert(row && !row.quest, 'a plain loot row, not a quest drop');
      eq(row.minLevel, 14, 'from level 14 (the Moor Scarab name)');
      assert(row.chance >= 0.25 && row.chance <= 0.5, `rate ${row.chance} sits with cloth (0.25), meat (0.3 to 0.4) and boss materials (0.4 to 0.5)`);
      eq(t.loot.junk, 'scarab_shell', 'plain Scarab Shell is still the junk');
      eq(t.names[14], 'Moor Scarab', 'the level 14 name');
      const w = createWorld({ seed: 3, content: C });
      const moor = w.state.ents.filter((e) => e.kind === 'mob' && e.template === 'moss_scarab' && e.level === 14);
      assert(moor.length >= 4, `the Gorse Heath camp (${moor.length} Moor Scarabs)`);
      assert(moor.every((m) => m.name === 'Moor Scarab'), 'each is named Moor Scarab');
    },
  },
  {
    name: 'drops: a Journeyman (hero level 12 to 18) gets Moor Scarab Shell from the Moor Scarab at about 0.4; lower scarabs never; plain shells still drop',
    fn() {
      const C = content();
      eq(C.professions.ranks[2].name, 'Journeyman', 'Journeyman is rank 3');
      const J = C.professions.ranks[2];
      assert(J.cap >= 80 && C.professions.ranks[1].cap === 60, 'Journeyman covers skill 60 to 80');
      for (const L of [J.level, 14, 18]) {
        const got = rolls('moss_scarab', 14, L, 400);
        const n = got.moor_scarab_shell || 0;
        assert(n >= 120 && n <= 200, `hero level ${L}: ${n} of 400 kills (about 160)`);
        assert((got.scarab_shell || 0) > 80, `hero level ${L}: plain Scarab Shell still drops (${got.scarab_shell})`);
      }
      for (const [ml, hl] of [[2, 2], [8, 8], [13, 13]]) eq(rolls('moss_scarab', ml, hl, 300).moor_scarab_shell || 0, 0, `a level ${ml} Moss Scarab drops none`);
      // the rule every foe follows: a hero 5 levels over the foe gets coin only (loot.js rollKill)
      eq(rolls('moss_scarab', 14, 19, 200).moor_scarab_shell || 0, 0, 'grey at hero level 19: coin only');
    },
  },
  {
    name: 'in play: a level 14 Journeyman leatherworker (skill 60 to 80) kills Moor Scarabs, gets shells, and makes the Mist-Scale Coif (68)',
    fn() {
      const C = content(), todo = [];
      const w = createWorld({ seed: 11, content: C, systems: [{ id: 'killer', tick: (world) => { while (todo.length) todo.shift()(world); } }] });
      const p = w.get(w.addPlayer({ name: 'Ash', cls: 'wayfinder', level: 14, gold: 5000 }));
      run(w, 1);
      const hesper = npc(w, 'hesper');
      for (let i = 0; i < 3; i++) { standBy(p, hesper); w.enqueue(p.id, { t: 'prof_train', npc: hesper.id, prof: 'leatherwork' }); run(w, 1); }
      eq(p.prof.skills.leatherwork.rank, 3, 'Journeyman Leatherwork at hero level 14');
      p.prof.skills.leatherwork.v = 68;
      standBy(p, hesper); w.enqueue(p.id, { t: 'prof_recipe', npc: hesper.id, recipe: 'mist_scale_coif' }); run(w, 1);
      assert(p.prof.recipes.includes('mist_scale_coif'), 'learned the Mist-Scale Coif from the trainer');
      // the Gorse Heath camp: walk up and kill them, again and again (each is revived in place for the next kill)
      const camp = w.state.ents.filter((e) => e.kind === 'mob' && e.template === 'moss_scarab' && e.level === 14);
      let kills = 0;
      for (let i = 0; i < 40; i++) {
        const m = camp[i % camp.length];
        m.dead = false; m.hp = m.hpMax; m.respawnAt = null;
        p.zone = m.zone; p.x = m.x - 2 * 16; p.y = m.y;
        todo.push(() => { m.tagger = p.id; w.internals.combat.kill(m, p); });
        if (run(w, 1).some((e) => e.type === 'loot' && e.id === p.id && e.from === m.id && e.items.some((x) => x.item === 'moor_scarab_shell'))) kills++;
      }
      const shells = count(p, 'moor_scarab_shell');
      assert(shells >= 6 && kills > 0, `40 Moor Scarabs: ${shells} Moor Scarab Shell in the bag (about 16)`);
      // make two Coifs: the shell is the only reagent nothing else gives; Mist Leather comes from skill 60 hides
      for (const s of [...p.bag]) if (s.item !== 'moor_scarab_shell' && C.items[s.item] && (C.items[s.item].kind === 'junk' || C.items[s.item].kind === 'armor' || C.items[s.item].kind === 'weapon')) p.bag.splice(p.bag.indexOf(s), 1);
      p.bag.push({ item: 'mist_leather', qty: 12, uid: 9901 });
      const v0 = p.prof.skills.leatherwork.v;
      w.enqueue(p.id, { t: 'prof_craft', recipe: 'mist_scale_coif', qty: 2 }); run(w, 120);
      eq(count(p, 'mist_scale_coif'), 2, 'two Mist-Scale Coifs');
      eq(count(p, 'moor_scarab_shell'), shells - 4, 'two shells each');
      assert(p.prof.skills.leatherwork.v > v0, `Leatherwork skill went up (${v0} to ${p.prof.skills.leatherwork.v})`);
    },
  },
  {
    name: 'every recipe reagent has a source: a vendor, a foe that spawns (junk or a plain loot row), a node, a hide, cloth, meat, a fish, a boss material, or a recipe',
    fn() {
      const C = content(), P = C.professions, src = new Set();
      for (const n of Object.values(C.npcs || {})) for (const s of ((n.vendor || {}).items || [])) src.add(s.item);
      const w = createWorld({ seed: 3, content: C });
      const live = new Set(w.state.ents.filter((e) => e.kind === 'mob').map((e) => e.template));
      const elsewhere = JSON.stringify([C.dungeons, C.rares, C.raid, C.depths, C.rift, C.nightSpawns, C.spawns]);
      for (const [id, m] of Object.entries(C.mobs)) {
        if (!m.loot || !(live.has(id) || elsewhere.includes(`"${id}"`))) continue;
        src.add(m.loot.junk);
        for (const e of m.loot.table || []) if (!e.quest) src.add(e.item);
      }
      for (const k of Object.values(P.nodes)) for (const it of [k.item, k.stone, k.sand, k.rare]) src.add(it);
      for (const [, it] of P.skin.tiers) src.add(it);
      src.add(P.skin.vellum[0]); src.add(P.skin.rare[0]);
      for (const [, it] of P.cloth.tiers) src.add(it);
      for (const v of Object.values(P.meat || {})) src.add(v[0]);
      for (const [, it] of P.meatFallback.tiers) src.add(it);
      for (const a of Object.values(P.fish.areas)) { for (const [it] of a.catch) src.add(it); src.add(a.rare[0]); }
      for (const bd of Object.values(P.bossDrops)) for (const [it] of bd.mats) src.add(it);
      for (const r of Object.values(P.recipes)) src.add(r.makes.item);
      const missing = [];
      for (const r of Object.values(P.recipes)) for (const [it] of r.reagents) if (!src.has(it)) missing.push(`${it} (${r.id})`);
      eq(missing.join(', '), '', 'reagents with no source');
    },
  },
];
