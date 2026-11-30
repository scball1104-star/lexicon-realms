// Professions, the Grandmaster rank (src/data/professions3.js, lane prof3): the rank (225, hero level 35, 800 gold), a
// recipe to skill on at every point from 150 to 225 in every craft, tier 6 nodes in the Millrace and tier 7 on Keepers'
// Terrace (zones of their own), crafted gear under the Weir Works' and the Sealed Stacks' drops, one boss Pattern per
// craft in each place, the 30 to 40 hides, cloth, meat, world Patterns and waters, and an old Master save training on.
import { assert, eq } from './_fixtures.mjs';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { RECIPES_BY_PROF, RECIPES, RANKS, SKILL_MAX, recipeColor, NODE_AREAS } from '../../src/data/professions.js';
import { RANKS3, RECIPES3, BOSS_DROPS3 } from '../../src/data/professions3.js';

let _C = null;
const content = () => _C || (_C = buildContent());
const world = (seed = 5) => createWorld({ seed, content: content() });
const run = (w, n) => { const all = []; for (let i = 0; i < n; i++) all.push(...w.step()); return all; };
const ofType = (evs, t) => evs.filter((e) => e.type === t);
const npc = (w, t) => w.state.ents.find((e) => e.kind === 'npc' && e.template === t);
const nodes = (w, pred = () => true) => w.state.ents.filter((e) => e.kind === 'object' && e.node && e.node.gather && pred(e));
const count = (p, item) => [...(p.bag || []), ...(p.gbag || [])].filter((s) => s.item === item).reduce((n, s) => n + s.qty, 0);
const standBy = (p, e) => { p.x = e.x - 10 * 16; p.y = e.y; };
const sum = (s) => Object.entries(s || {}).filter(([k]) => k !== 'crit' && k !== 'speed').reduce((a, [, b]) => a + b, 0);
const CRAFTS = ['smithing', 'leatherwork', 'tailoring', 'alchemy', 'inscription'];

export const tests = [
  {
    name: 'data: Grandmaster is the sixth rank (cap 225, hero level 35, 800 gold); every craft has a recipe to skill on at every point from 150 to 225',
    fn() {
      const C = content(), P = C.professions;
      // Keeper (cap 45, src/data/professions4.js) is the seventh rank, to 300: qa/tests/keeper.test.mjs
      eq(SKILL_MAX, 300, 'skill max (225 before Keeper)'); eq(P.max, 300, 'content max');
      eq(RANKS.length, 7, 'seven ranks (six before Keeper)');
      const gm = RANKS[5];
      eq(gm.name, 'Grandmaster'); eq(gm.cap, 225); eq(gm.level, 35); eq(gm.gold, 800);
      eq(RANKS3[0], gm, 'from professions3.js');
      for (const prof of [...CRAFTS, 'cooking', 'first_aid']) {
        const list = RECIPES_BY_PROF[prof];
        assert(RECIPES3[prof] && RECIPES3[prof].length >= 4, `${prof} has new recipes`);
        const trained = list.filter((r) => r.source === 'trainer');
        // orange or yellow at every skill from 150 to 224: a trainer recipe within 0 to 19 under it
        for (let s = 150; s < 225; s++) {
          assert(trained.some((r) => ['orange', 'yellow'].includes(recipeColor(s, r.skill))), `${prof}: nothing orange or yellow to train at ${s}`);
        }
        const gm = RECIPES3[prof].map((r) => r[2]);
        assert(Math.max(...gm) >= 215 && Math.max(...gm) <= 225, `${prof}: the Grandmaster rows top out near 225`);
      }
      for (const r of Object.values(RECIPES)) {
        assert(r.skill <= SKILL_MAX, `${r.id} skill`);
        assert(C.items[r.makes.item], `${r.id} makes ${r.makes.item}`);
        for (const [i, k] of r.reagents) assert(C.items[i] && k > 0, `${r.id} needs ${i}`);
        if (r.source !== 'trainer') assert(C.items[`pattern_${r.id}`], `${r.id} has a Pattern`);
      }
      // new items: icons and no dashes in their words
      for (const rows of Object.values(RECIPES3)) for (const [id] of rows) {
        const it = C.items[RECIPES[id].makes.item];
        assert(it && it.icon, `${id} icon`);
        assert(!/[–—]/.test(`${it.name} ${it.text || ''} ${RECIPES[id].name}`), `${id}: no em or en dash`);
      }
    },
  },
  {
    name: 'nodes: Riverlode and Millwort (150) in the Millrace, Keepstone and Hourwort (185) on Keepers\' Terrace, a third of each up in its own zone',
    fn() {
      const C = content(), P = C.professions;
      eq(P.nodes.riverlode_seam.skill, 150); eq(P.nodes.millwort.skill, 150); eq(P.nodes.keepstone_seam.skill, 185); eq(P.nodes.hourwort_bed.skill, 185);
      for (const [area, zone] of [['millrace', 'millrace'], ['keepers_terrace', 'keepers_terrace']]) {
        eq(NODE_AREAS[area].zone, zone, `${area} is a zone`);
        for (const kind of ['ore', 'herb']) {
          const pool = P.pools[`${area}:${kind}`];
          assert(pool && pool.zone === zone && pool.points.length === 30, `${area} ${kind} pool`);
        }
      }
      const w = world(21);
      for (const [zone, ore, herb] of [['millrace', 'riverlode_seam', 'millwort'], ['keepers_terrace', 'keepstone_seam', 'hourwort_bed']]) {
        eq(nodes(w, (e) => e.zone === zone && e.node.gather.node === ore).length, 10, `${zone} ore up`);
        eq(nodes(w, (e) => e.zone === zone && e.node.gather.node === herb).length, 10, `${zone} herbs up`);
      }
      // the world's own nodes did not move zone
      eq(nodes(w, (e) => e.zone === C.worldId).length, 60, 'the world keeps its 60');
    },
  },
  {
    name: 'trainers: Grandmaster needs Master, hero level 35 and 800 gold; an old Master save at 150 trains on; the cap holds at 225',
    fn() {
      const w = world(22);
      // an old save: Master Mining at 150 (no Grandmaster in it)
      const id = w.addPlayer({ name: 'Old', cls: 'warden', level: 34, gold: 900, prof: { skills: { mining: { v: 150, rank: 5 } }, recipes: [] } });
      const p = w.get(id);
      eq(p.prof.skills.mining.v, 150, 'skill kept'); eq(p.prof.skills.mining.rank, 5, 'Master kept');
      const g = npc(w, 'garrick');
      standBy(p, g);
      w.enqueue(p.id, { t: 'prof_train', npc: g.id, prof: 'mining' });
      assert(ofType(run(w, 1), 'prof_fail').some((e) => e.reason === 'level' && e.need === 35), 'Grandmaster needs level 35');
      w.setLevel(p.id, 35); p.gold = 799;
      w.enqueue(p.id, { t: 'prof_train', npc: g.id, prof: 'mining' });
      assert(ofType(run(w, 1), 'prof_fail').some((e) => e.reason === 'gold'), '800 gold');
      p.gold = 900;
      w.enqueue(p.id, { t: 'prof_train', npc: g.id, prof: 'mining' });
      const ev = run(w, 1);
      const r = ofType(ev, 'prof').find((e) => e.kind === 'rank');
      assert(r && r.rankName === 'Grandmaster' && r.cap === 225, 'Grandmaster, cap 225');
      eq(p.prof.skills.mining.rank, 6); eq(p.gold, 100, '800 gold paid');
      w.enqueue(p.id, { t: 'prof_train', npc: g.id, prof: 'mining' });
      // Keeper is the next rank (qa/tests/keeper.test.mjs): it needs hero level 45
      assert(ofType(run(w, 1), 'prof_fail').some((e) => e.reason === 'level' && e.need === 45), 'Keeper needs level 45');
      // a save at Grandmaster round-trips; a skill past 225 is clamped
      p.prof.skills.mining.v = 201;
      const save = JSON.parse(JSON.stringify(w.saveFields(p.id)));
      eq(save.prof.skills.mining.rank, 6, 'saved at Grandmaster');
      const id2 = w.addPlayer({ name: 'Back', cls: 'warden', level: 36, ...save });
      eq(w.get(id2).prof.skills.mining.v, 201, 'skill back'); eq(w.get(id2).prof.skills.mining.rank, 6, 'rank back');
      const id3 = w.addPlayer({ name: 'Over', cls: 'warden', level: 40, prof: { skills: { mining: { v: 999, rank: 6 } }, recipes: [] } });
      eq(w.get(id3).prof.skills.mining.v, 225, 'clamped to 225');
    },
  },
  {
    name: 'gather: a Grandmaster miner works a Riverlode Seam in the Millrace (Racewater stone, Weir Agate sometimes); a Keepstone Seam needs 185',
    fn() {
      const w = world(23);
      const seam = nodes(w, (e) => e.zone === 'millrace' && e.node.gather.node === 'riverlode_seam')[0];
      const pt = seam.node.gather.pt;
      const id = w.addPlayer({ name: 'Miner', cls: 'warden', zone: 'millrace', x: pt[0], y: pt[1], level: 35, prof: { skills: { mining: { v: 149, rank: 6 } }, recipes: [] } });
      const p = w.get(id);
      for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === 'millrace') { m.dead = true; m.respawnAt = 1e9; }
      standBy(p, seam);
      w.enqueue(p.id, { t: 'interact', id: seam.id });
      assert(ofType(run(w, 1), 'prof_fail').some((e) => e.reason === 'skill' && e.need === 150), 'needs Mining 150');
      p.prof.skills.mining.v = 150;
      w.enqueue(p.id, { t: 'interact', id: seam.id });
      run(w, 45);
      assert(count(p, 'riverlode_ore') >= 1, 'riverlode ore');
      eq(p.prof.skills.mining.v, 151, 'orange: +1');
      const keep = nodes(w, (e) => e.zone === 'keepers_terrace' && e.node.gather.node === 'keepstone_seam')[0];
      const kp = keep.node.gather.pt;
      const id2 = w.addPlayer({ name: 'Keep', cls: 'warden', zone: 'keepers_terrace', x: kp[0], y: kp[1], level: 36, prof: { skills: { mining: { v: 170, rank: 6 } }, recipes: [] } });
      const q = w.get(id2);
      standBy(q, keep);
      w.enqueue(q.id, { t: 'interact', id: keep.id });
      assert(ofType(run(w, 1), 'prof_fail').some((e) => e.reason === 'skill' && e.need === 185), 'needs Mining 185');
    },
  },
  {
    name: 'craft: a Grandmaster smith smelts riverlode and makes Riverlode Sabatons (ilvl 31, magic); the skill goes up',
    fn() {
      const w = world(24);
      const id = w.addPlayer({ name: 'Smith', cls: 'warden', level: 35, gold: 5000, prof: { skills: { smithing: { v: 150, rank: 6 } }, recipes: ['smelt_riverlode', 'riverlode_sabatons'] } });
      const p = w.get(id);
      p.bag.push({ item: 'riverlode_ore', qty: 14, uid: 901 }, { item: 'smith_flux', qty: 2, uid: 902 });
      w.enqueue(p.id, { t: 'prof_craft', recipe: 'smelt_riverlode', qty: 7 }); run(w, 230);
      eq(count(p, 'riverlode_bar'), 7, 'seven bars');
      assert(p.prof.skills.smithing.v >= 155, `skill ${p.prof.skills.smithing.v}`);
      w.enqueue(p.id, { t: 'prof_craft', recipe: 'riverlode_sabatons', qty: 1 }); run(w, 40);
      const s = [...p.bag].find((x) => x.item === 'riverlode_sabatons');
      assert(s && s.inst && s.inst.ilvl === 31 && s.inst.rarity === 'magic', 'the sabatons, with their instance');
    },
  },
  {
    name: 'gear: crafted pieces of the 30 to 40 band stay under the Weir Works\' and the Sealed Stacks\' drops (ilvl and stats)',
    fn() {
      const C = content();
      const drops = (d) => [...Object.values(C.dungeons[d].drops || {}).flat(), ...((C.dungeons[d].rare && [].concat(C.dungeons[d].rare)) || [])]
        .map((i) => C.items[typeof i === 'string' ? i : i.item]).filter((i) => i && i.slot !== 'trinket');
      const ww = drops('weir_works'), ss = drops('sealed_stacks');
      assert(ww.length >= 5 && ss.length >= 5, 'the places\' rares');
      const top = (list) => ({ ilvl: Math.min(...list.map((i) => i.level)), stats: Math.max(...list.map((i) => sum(i.stats))) });
      const W = top(ww), S = top(ss);
      eq(W.ilvl, 35, 'Weir Works rares 35'); eq(S.ilvl, 39, 'the Stacks rares 39');
      // the named magic pieces of each band (fixed stats): crafted blues are lighter
      const named = (ids) => Math.min(...ids.map((i) => sum(C.items[i].stats)));
      const wwMagic = named(['gallery_wader_boots', 'sluice_iron_gloves', 'undershot_hood']);
      const ktMagic = named(['hour_garden_helm', 'tenders_wrist_gauntlets', 'unread_hood', 'wet_aisle_boots']);
      const crafted = Object.values(C.items).filter((i) => i.crafted && i.level >= 30 && i.level <= 40);   // 41 and up: Keeper (qa/tests/keeper.test.mjs)
      assert(crafted.length >= 40, `crafted 30 to 40 pieces ${crafted.length}`);
      for (const it of crafted) {
        const band = it.level <= 34 ? W : S, magic = it.level <= 34 ? wwMagic : ktMagic;
        assert(it.level <= band.ilvl - 1, `${it.id} ilvl ${it.level} under ${band.ilvl}`);
        if (it.rarity === 'rare') assert(sum(it.stats) < band.stats, `${it.id} stats ${sum(it.stats)} under the rares' ${band.stats}`);
        else assert(sum(it.stats) <= magic - 1, `${it.id} stats ${sum(it.stats)} under the named magic ${magic}`);
      }
    },
  },
  {
    name: 'Patterns: the Wheel-Keeper drops the Weir Works\' five, the Stacks bosses theirs (one per craft each), with the places\' materials',
    fn() {
      const C = content(), P = C.professions;
      for (const d of ['weir_works', 'sealed_stacks']) {
        const bd = P.bossDrops[d];
        eq(bd, BOSS_DROPS3[d], d);
        eq(bd.patterns.map((r) => RECIPES[r].prof).sort().join(), CRAFTS.slice().sort().join(), `${d}: one per craft`);
        for (const r of bd.patterns) assert(RECIPES[r].source === `boss:${d}` && C.items[`pattern_${r}`].rarity === 'rare', `${d}: ${r}`);
      }
      const w = world(25), PF = w.internals.prof;
      const p = w.get(w.addPlayer({ name: 'Raider', cls: 'mender', level: 38 }));
      const roll = (template, zone, level, n) => {
        const got = {};
        for (let i = 0; i < n; i++) { const d = { gold: 0, items: [] }; PF.extraLoot({ template, zone, level }, p, d); for (const x of d.items) got[x.item] = (got[x.item] || 0) + x.qty; }
        return got;
      };
      const ww = roll('wheel_keeper', 'weir_works#3', 35, 400);
      // a boss also rolls the world Pattern band of its level like any foe (extraLoot), so a world Pattern may show up
      // among 400 kills (seed luck: it did at seeds 3, 4, 5 and 7 before the int15 join, and at 25 after it); every
      // boss-sourced Pattern must be one of the Weir Works' five
      const wwPat = Object.keys(ww).filter((k) => k.startsWith('pattern_'));
      const wwBoss = wwPat.filter((k) => RECIPES[k.slice(8)].source !== 'world');
      assert(wwBoss.length >= 4 && wwBoss.every((k) => BOSS_DROPS3.weir_works.patterns.includes(k.slice(8))), `Weir Works Patterns ${wwPat}`);
      assert(ww.spoke_iron > 100 && ww.washed_ledger > 80, 'Weir Works materials');
      for (const b of ['ss_shelver', 'ss_blotter', 'ss_underreader']) {
        const got = roll(b, 'sealed_stacks#1', 39, 300);
        assert(Object.keys(got).some((k) => k.startsWith('pattern_') && BOSS_DROPS3.sealed_stacks.patterns.includes(k.slice(8))), `${b} drops a Stacks Pattern`);
        assert(got.shelf_iron > 50, `${b} drops Shelf Iron`);
      }
      // a foe of the Terrace (not a boss) drops none of them
      const trash = roll('kt_tender', 'keepers_terrace', 37, 300);
      assert(!Object.keys(trash).some((k) => BOSS_DROPS3.sealed_stacks.patterns.includes(k.slice(8))), 'no boss Patterns from trash');
    },
  },
  {
    name: 'drops: Racewater Hide and Knotwolf Hide by beast level, Millcloth and Keeper\'s Linen by foe level, world Patterns of the new range from foes of 31 to 40',
    fn() {
      const w = world(26), PF = w.internals.prof;
      const rat = PF.skinOf({ kind: 'mob', template: 'weir_rat', level: 31 });
      eq(rat.item, 'race_hide'); eq(rat.skill, 135);
      const wolf = PF.skinOf({ kind: 'mob', template: 'kt_knotwolf', level: 37 });
      eq(wolf.item, 'knotwolf_hide'); eq(wolf.skill, 165);
      eq(PF.skinOf({ kind: 'mob', template: 'kt_knotwolf', level: 80 }).skill, 300, 'Skinning stops at the max (300 since Keeper)');
      const p = w.get(w.addPlayer({ name: 'Ash', cls: 'wayfinder', level: 36 }));
      const cloth = (template, level) => { const got = {}; for (let i = 0; i < 400; i++) { const d = { gold: 0, items: [] }; PF.extraLoot({ template, zone: 'millrace', level }, p, d); for (const x of d.items) got[x.item] = (got[x.item] || 0) + 1; } return got; };
      const dr = cloth('drowned_drover', 33);
      assert(dr.millcloth > 60 && !dr.emberweave, `drovers drop Millcloth ${dr.millcloth}`);
      const co = cloth('kt_crossed_off', 37);
      assert(co.keepers_linen > 60 && !co.millcloth, `the Crossed-off drop Keeper's Linen ${co.keepers_linen}`);
      const hound = cloth('silt_hound', 33);
      assert(hound.river_haunch > 80, `Millrace beasts drop River Haunch ${hound.river_haunch}`);
      // world Patterns (0.4% a kill): a level 33 foe rolls the 150 to 179 band, a level 39 foe the 210 and up band
      const pats = (level) => { const out = new Set(); for (let i = 0; i < 6000; i++) { const d = { gold: 0, items: [] }; PF.extraLoot({ template: 'drowned_drover', zone: 'millrace', level }, { ...p, level }, d); for (const x of d.items) if (x.item.startsWith('pattern_')) out.add(RECIPES[x.item.slice(8)].skill); } return [...out]; };
      const a = pats(33), b = pats(39);
      assert(a.length && a.every((s) => s >= 150 && s < 180), `level 33: ${a}`);
      assert(b.length && b.every((s) => s >= 210), `level 39: ${b}`);
    },
  },
  {
    name: 'Fishing: the Millrace\'s water (150) and the Weir Works\' (196); an unnamed water past level 30 reads by its levels',
    fn() {
      const C = content(), F = C.professions.fish;
      eq(F.areas.millrace.skill, 150); eq(F.areas.weir_works.skill, 196);
      for (const [it] of [...F.areas.millrace.catch, ...F.areas.weir_works.catch]) assert(C.items[it] && C.items[it].kind === 'material', `${it} is a fish`);
      const w = world(27), PF = w.internals.prof;
      const Z = C.zones.millrace;
      let spot = null;
      for (let y = 2; y < Z.h - 2 && !spot; y++) for (let x = 2; x < Z.w - 2 && !spot; x++) if (Z.collision[y][x] === '.' && Z.collision[y][x + 1] === '~') spot = [x, y];
      const p = w.get(w.addPlayer({ name: 'Angler', cls: 'wayfinder', zone: 'millrace', x: spot[0], y: spot[1], level: 35, prof: { skills: { fishing: { v: 160, rank: 6 } }, recipes: [] } }));
      assert(PF.waterNear(p), 'water in reach');
      eq(PF.fishArea(p).id, 'millrace', 'the Millrace table (by name, or by the hub levels)');
      eq(F.bands[F.bands.length - 1][1], 'weir_works', 'the deepest band');
    },
  },
];
void RECIPES_BY_PROF;
