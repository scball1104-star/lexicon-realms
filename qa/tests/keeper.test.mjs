// Professions, the Keeper rank (stage 3 cap 45, src/data/professions4.js; BRIEF_cap45_lampfall.md section 4): the rank
// (300, hero level 45, 2,000 gold), a recipe to skill on at every point from 225 to 300 in every craft that has its
// materials today (Leatherwork, Tailoring, Cooking, First Aid) and in the rows that came with the Lampfall nodes
// (Smithing, Alchemy, Inscription; merged at the int15 join), the node kinds with the brief's ids (lampstone_seam, wickreed_bed; placed by lane
// s3zone, so not yet in NODE_KINDS), Dusk Hound Hide, Lampwick Cloth and Dusk Hound Haunch from 41 and up, crafted gear
// one ilvl under the Lampblack Mine's rare (44) and a Grandmaster save training on.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { RECIPES_BY_PROF, RECIPES, RANKS, SKILL_MAX, recipeColor, NODE_KINDS, PROF_ITEMS } from '../../src/data/professions.js';
import { RANKS4, RECIPES4, RECIPES4_NODES, NODE_KINDS4, MATS4, GEAR4_IDS } from '../../src/data/professions4.js';

let _C = null;
const content = () => _C || (_C = buildContent());
const world = (seed = 5) => createWorld({ seed, content: content() });
const run = (w, n) => { const all = []; for (let i = 0; i < n; i++) all.push(...w.step()); return all; };
const ofType = (evs, t) => evs.filter((e) => e.type === t);
const npc = (w, t) => w.state.ents.find((e) => e.kind === 'npc' && e.template === t);
const count = (p, item) => [...(p.bag || []), ...(p.gbag || [])].filter((s) => s.item === item).reduce((n, s) => n + s.qty, 0);
const standBy = (p, e) => { p.x = e.x - 10 * 16; p.y = e.y; };
const sum = (s) => Object.entries(s || {}).filter(([k]) => k !== 'crit' && k !== 'speed').reduce((a, [, b]) => a + b, 0);
const DASH = /[–—]/;

export const tests = [
  {
    name: 'keeper: the seventh rank (cap 300, hero level 45, 2,000 gold); every craft has a trainer recipe to skill on at every point from 225 to 300',
    fn() {
      const C = content(), P = C.professions;
      eq(SKILL_MAX, 300); eq(P.max, 300);
      eq(RANKS.length, 7, 'seven ranks');
      const k = RANKS[6];
      eq(k, RANKS4[0], 'from professions4.js');
      eq(k.id, 'keeper'); eq(k.name, 'Keeper'); eq(k.cap, 300); eq(k.level, 45); eq(k.gold, 2000);
      eq(RANKS[5].cap, 225, 'after Grandmaster (225)');
      const cover = (prof, rows) => {
        for (let s = 225; s < 300; s++) assert(rows.some((r) => r.source === 'trainer' && ['orange', 'yellow'].includes(recipeColor(s, r.skill))), `${prof}: nothing orange or yellow to train at ${s}`);
      };
      // merged today: Leatherwork, Tailoring, Cooking, First Aid
      for (const prof of Object.keys(RECIPES4)) {
        cover(prof, RECIPES_BY_PROF[prof]);
        const top = Math.max(...RECIPES4[prof].map((r) => r[2]));
        assert(top >= 280 && top <= 300, `${prof}: Keeper rows top out at ${top}`);
      }
      // the rows that needed the Lampfall nodes (Smithing, Alchemy, Inscription; Cooking's two too): merged in the int15
      // join, every row from the trainer at its own skill, and each craft covers 225 to 300 off the merged rows alone
      for (const [prof, rows] of Object.entries(RECIPES4_NODES)) for (const [id, , skill] of rows) {
        const r = RECIPES[id];
        assert(r && r.prof === prof && r.source === 'trainer' && r.skill === skill, `${prof}: ${id} merged from the trainer at ${skill}`);
      }
      for (const prof of ['smithing', 'alchemy', 'inscription']) {
        cover(prof, RECIPES_BY_PROF[prof]);
        const top = Math.max(...RECIPES4_NODES[prof].map((r) => r[2]));
        assert(top >= 280 && top <= 300, `${prof}: Keeper rows top out at ${top}`);
      }
      for (const r of Object.values(RECIPES)) assert(r.skill <= 300, `${r.id} skill`);
      for (const rows of Object.values(RECIPES4)) for (const [id] of rows) {
        const r = RECIPES[id];
        assert(r && r.source === 'trainer', `${id} merged, from the trainer`);
        const it = C.items[r.makes.item];
        assert(it && it.icon, `${id} makes ${r.makes.item}`);
        for (const [i, n] of r.reagents) assert(C.items[i] && n > 0, `${id} needs ${i}`);
        assert(!DASH.test(`${it.name} ${it.text || ''} ${r.name}`), `${id}: no em or en dash`);
      }
      for (const [id, name, , , , text] of MATS4) { assert(PROF_ITEMS[id] && PROF_ITEMS[id].kind === 'material', `${id} is an item`); assert(!DASH.test(name + text), `${id}: no dash`); }
    },
  },
  {
    name: 'keeper: the node kinds carry the brief\'s ids (lampstone_seam for Mining, wickreed_bed for Herbalism) at skill 225; they wait for Lampfall to place them',
    fn() {
      eq(Object.keys(NODE_KINDS4).join(), 'lampstone_seam,wickreed_bed');
      const ore = NODE_KINDS4.lampstone_seam, herb = NODE_KINDS4.wickreed_bed;
      eq(ore.prof, 'mining'); eq(ore.kind, 'ore'); eq(ore.skill, 225); eq(ore.item, 'lampstone_ore'); eq(ore.stone, 'cairn_stone'); eq(ore.rare, 'cairn_spar');
      eq(herb.prof, 'herbalism'); eq(herb.kind, 'herb'); eq(herb.skill, 225); eq(herb.item, 'wickreed');
      const C = content();
      for (const k of Object.values(NODE_KINDS4)) {
        for (const it of [k.item, k.stone, k.rare].filter(Boolean)) assert(C.items[it], `${k.id}: ${it} is an item`);
        // placed by lane s3zone (a Lampfall NODE_AREAS entry and points); merged into NODE_KINDS then, unchanged
        if (NODE_KINDS[k.id]) eq(JSON.stringify(NODE_KINDS[k.id]), JSON.stringify(k), `${k.id} merged unchanged`);
      }
      // every reagent of the rows that wait comes from these nodes, a vendor good, or an item already made
      const have = new Set([...Object.values(NODE_KINDS4).flatMap((k) => [k.item, k.stone, k.rare]), ...Object.values(RECIPES4_NODES).flat().map((r) => (typeof r[3] === 'string' ? r[3] : null))]);
      for (const rows of Object.values(RECIPES4_NODES)) for (const [id, , , , reagents] of rows) for (const [i] of reagents) {
        assert(C.items[i], `${id} needs ${i}`);
        if (i.startsWith('lampstone') || i.startsWith('wickreed') || i.startsWith('cairn')) assert(have.has(i), `${id}: ${i} has a source once the nodes are placed`);
      }
    },
  },
  {
    name: 'keeper: trains at hero level 45 for 2,000 gold after Grandmaster; an old Grandmaster save at 225 trains on; the cap holds at 300',
    fn() {
      const w = world(45);
      const id = w.addPlayer({ name: 'Old', cls: 'wayfinder', level: 44, gold: 2500, prof: { skills: { leatherwork: { v: 225, rank: 6 } }, recipes: [] } });
      const p = w.get(id);
      eq(p.prof.skills.leatherwork.v, 225, 'skill kept'); eq(p.prof.skills.leatherwork.rank, 6, 'Grandmaster kept');
      const t = npc(w, 'hesper');
      standBy(p, t);
      w.enqueue(p.id, { t: 'prof_train', npc: t.id, prof: 'leatherwork' });
      assert(ofType(run(w, 1), 'prof_fail').some((e) => e.reason === 'level' && e.need === 45), 'Keeper needs level 45');
      w.setLevel(p.id, 45); p.gold = 1999;
      w.enqueue(p.id, { t: 'prof_train', npc: t.id, prof: 'leatherwork' });
      assert(ofType(run(w, 1), 'prof_fail').some((e) => e.reason === 'gold'), '2,000 gold');
      p.gold = 2500;
      w.enqueue(p.id, { t: 'prof_train', npc: t.id, prof: 'leatherwork' });
      const r = ofType(run(w, 1), 'prof').find((e) => e.kind === 'rank');
      assert(r && r.rankName === 'Keeper' && r.cap === 300, 'Keeper, cap 300');
      eq(p.prof.skills.leatherwork.rank, 7); eq(p.gold, 500, '2,000 gold paid');
      w.enqueue(p.id, { t: 'prof_train', npc: t.id, prof: 'leatherwork' });
      assert(ofType(run(w, 1), 'prof_fail').some((e) => e.reason === 'max_rank'), 'no rank past Keeper');
      const id3 = w.addPlayer({ name: 'Over', cls: 'warden', level: 45, prof: { skills: { mining: { v: 999, rank: 7 } }, recipes: [] } });
      eq(w.get(id3).prof.skills.mining.v, 300, 'clamped to 300');
    },
  },
  {
    name: 'keeper: a Keeper leatherworker cures Dusk Hound Leather and makes Dusk Hound Gloves (ilvl 41, magic); the skill goes up past 225',
    fn() {
      const w = world(46);
      const id = w.addPlayer({ name: 'Tanner', cls: 'wayfinder', level: 45, gold: 9000, prof: { skills: { leatherwork: { v: 225, rank: 7 } }, recipes: ['cure_dusk_hound_leather', 'dusk_hound_gloves'] } });
      const p = w.get(id);
      p.bag.push({ item: 'dusk_hound_hide', qty: 16, uid: 951 }, { item: 'tanners_salt', qty: 8, uid: 952 }, { item: 'fine_thread', qty: 2, uid: 953 });
      w.enqueue(p.id, { t: 'prof_craft', recipe: 'cure_dusk_hound_leather', qty: 8 }); run(w, 260);
      eq(count(p, 'dusk_hound_leather'), 8, 'eight leathers');
      assert(p.prof.skills.leatherwork.v > 225, `skill ${p.prof.skills.leatherwork.v}`);
      w.enqueue(p.id, { t: 'prof_craft', recipe: 'dusk_hound_gloves', qty: 1 }); run(w, 40);
      eq(count(p, 'dusk_hound_gloves'), 1, 'the gloves');
      const it = content().items.dusk_hound_gloves;
      eq(it.level, 41); eq(it.rarity, 'magic'); eq(it.slot, 'hands'); eq(sum(it.stats), 13);
    },
  },
  {
    name: 'keeper: crafted gear is ilvl 41 to 43, one ilvl or more under the Lampblack Mine\'s rare (44), two stats, 13 points to 42 and 14 at 43',
    fn() {
      const C = content();
      const ids = Object.keys(GEAR4_IDS);
      assert(ids.length >= 25, `${ids.length} Keeper pieces`);
      const merged = ids.filter((id) => C.items[id]);
      assert(merged.length >= 13, `${merged.length} merged today (Leatherwork and Tailoring)`);
      for (const rows of [...Object.values(RECIPES4), ...Object.values(RECIPES4_NODES)]) for (const r of rows) {
        if (!r[3] || !r[3].gear) continue;
        const [gid, , , , ilvl, rarity, stats] = r[3].gear;
        assert(ilvl >= 41 && ilvl <= 43, `${gid} ilvl ${ilvl}`);
        eq(rarity, 'magic', `${gid}: a crafted blue`);
        eq(Object.keys(stats).length, 2, `${gid}: two stats`);
        eq(sum(stats), ilvl === 43 ? 14 : 13, `${gid} points`);
      }
      for (const id of merged) { const it = C.items[id]; assert(it.crafted && it.level <= 43, `${id} built as crafted gear`); }
    },
  },
  {
    name: 'keeper: Dusk Hound Hide from beasts of 41 and up (Skinning 185), Lampwick Cloth and Dusk Hound Haunch from 41; 40 still gives the Terrace\'s',
    fn() {
      const w = world(47), PF = w.internals.prof;
      const at = (L) => PF.skinOf({ kind: 'mob', template: 'kt_knotwolf', level: L });
      eq(at(40).item, 'knotwolf_hide', '40: the Terrace hide'); eq(at(41).item, 'dusk_hound_hide'); eq(at(41).skill, 185); eq(at(45).skill, 205);
      const P = content().professions;
      eq(P.cloth.tiers[P.cloth.tiers.length - 1].join(), '41,lampwick_cloth');
      eq(P.meatFallback.tiers[P.meatFallback.tiers.length - 1].join(), '41,dusk_hound_haunch');
      const p = w.get(w.addPlayer({ name: 'Ash', cls: 'wayfinder', level: 44 }));
      const got = {};
      for (let i = 0; i < 400; i++) { const d = { gold: 0, items: [] }; PF.extraLoot({ template: 'drowned_drover', zone: 'millrace', level: 43 }, p, d); for (const x of d.items) got[x.item] = (got[x.item] || 0) + 1; }
      assert(got.lampwick_cloth > 60 && !got.keepers_linen, `a level 43 walker drops Lampwick Cloth (${got.lampwick_cloth})`);
    },
  },
];
