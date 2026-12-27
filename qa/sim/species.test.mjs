// Species slice 1 (BACKLOG 249, ?species=1; design notes/species/SPECIES_DESIGN.md sections 2 and 3): each people's two
// traits apply to that people only and only in their condition; an unknown or missing id plays as Hearthkin; the four new
// hooks (Lantern Stone cooldown, gather and skin time, the extra craft, the word door's first lit letter) are no-ops
// for everyone else; the one-time card's command picks once.
import { assert, eq } from './_fixtures.mjs';
import { createWorld, TILE } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { applySpecies, SPECIES_IDS, SPECIES } from '../../src/data/species.js';
import { speciesMod, speciesTraitMods } from '../../src/sim/species.js';
import { bagAdd } from '../../src/sim/loot.js';
import { WORD_DOORS } from '../../src/data/word_doors.js';

let _C = null, _S = null;
const base = () => _C || (_C = { ...buildContent(), spawns: [], nightSpawns: [] });
const spc = () => _S || (_S = applySpecies(base()));
const near = (a, b) => Math.abs(a - b) < 1e-9;
function heroIn(w, species, extra = {}) { const id = w.addPlayer({ name: `H${w.state.ents.length}`, cls: 'warden', level: 20, ...(species ? { species } : {}), ...extra }); return w.get(id); }
const run = (w, n) => { const all = []; for (let i = 0; i < n; i++) all.push(...w.step()); return all; };

// every combat trait's stat and the value it gives its own people in its condition (1 / 0: no effect)
const CHECKS = [
  ['hearthkin', 'damageTaken', 'mul', 0.96, (e) => { e.hp = Math.floor(e.hpMax * 0.3); }],
  ['inkborn', 'resist', 'add', 0.08, null, { school: 'ink' }],
  ['inkborn', 'resist', 'add', 0.08, null, { school: 'shadow' }],
  ['pageling', 'dodge', 'add', 0.01, null],
  ['lampwing', 'speed', 'add', 0.025, (e) => { e.inCombat = false; }],
  ['lampwing', 'damageDone', 'mul', 1.025, (e, w) => { e.inCombat = true; e.combatSince = w.tick; }],
  ['wickfolk', 'hpRegenPct', 'add', 0.0005, null],
];

// a trait paused for balance (12/27) gives nothing
const live = (id, stat) => !SPECIES[id].traits.some((t) => t.paused && t.mods.some((m) => m.stat === stat));

export const tests = [
  {
    name: 'species: each combat trait applies to its own people only, in its condition (all five x every trait stat)',
    fn() {
      const w = createWorld({ seed: 3, content: spc() });
      const w0 = createWorld({ seed: 3, content: base() });   // the same hero with the flag off: every non-species mod
      const S = w.internals.stats, S0 = w0.internals.stats;
      const e0 = heroIn(w0, null);
      for (const sp of SPECIES_IDS) {
        const e = heroIn(w, sp);
        for (const [own, stat, k, v, setup, ctx] of CHECKS) {
          if (setup) { setup(e, w); setup(e0, w0); }
          const got = S.mod(e, stat, ctx || {})[k], off = S0.mod(e0, stat, ctx || {})[k];
          const delta = k === 'mul' ? got / off : got - off;
          const want = sp === own && live(own, stat) ? v : k === 'mul' ? 1 : 0;
          assert(near(delta, want), `${sp} ${stat}${ctx ? ` ${ctx.school}` : ''}: ${delta} wants ${want}`);
          e.hp = e.hpMax; e.inCombat = false; e0.hp = e0.hpMax; e0.inCombat = false;
        }
      }
    },
  },
  {
    name: 'species: the conditions hold (Hold the Line not at 40% health, Lamp-Led not in combat, Flutter In gone at 4 s, ink not fire)',
    fn() {
      const w = createWorld({ seed: 3, content: spc() });
      const S = w.internals.stats;
      const h = heroIn(w, 'hearthkin'); h.hp = Math.floor(h.hpMax * 0.4);
      const tOff = (() => { const sv = h.species; h.species = 'inkborn'; const v = S.mod(h, 'damageTaken').mul; h.species = sv; return v; })();
      assert(near(S.mod(h, 'damageTaken').mul, tOff), 'Hold the Line off at 40%');
      h.hp = Math.floor(h.hpMax * 0.34); assert(near(S.mod(h, 'damageTaken').mul, tOff * 0.96), 'on at 34%');
      const l = heroIn(w, 'lampwing');
      l.inCombat = true; l.combatSince = w.tick;
      assert(near(S.mod(l, 'speed').add, 0), 'Lamp-Led off in combat');
      run(w, 4 * 20); l.inCombat = true;
      assert(near(S.mod(l, 'damageDone').mul, 1), 'Flutter In gone at 4 s');
      l.combatSince = w.tick - 79; assert(near(S.mod(l, 'damageDone').mul, live('lampwing', 'damageDone') ? 1.025 : 1), 'on at 3.95 s (1 while paused)');
      l.inCombat = false; assert(near(S.mod(l, 'speed').add, live('lampwing', 'speed') ? 0.025 : 0), 'Lamp-Led out of combat (0 while paused)');
      const i = heroIn(w, 'inkborn');
      assert(near(S.mod(i, 'resist', { school: 'fire' }).add, 0), 'no fire resist');
    },
  },
  {
    name: 'species: an unknown id plays (and is drawn) as Hearthkin but is kept as stored; none = Hearthkin; junk is dropped',
    fn() {
      const w = createWorld({ seed: 3, content: spc() });
      const u = heroIn(w, 'starfolk_v3');
      eq(u.species, 'starfolk_v3', 'kept');
      eq(speciesTraitMods(spc(), u).map((m) => m.stat).join(','), 'stoneCooldown,damageTaken', 'plays as Hearthkin');
      eq(w.saveFields(u.id).species, 'starfolk_v3', 'saved as stored');
      const n = heroIn(w, null);
      eq(n.species, undefined, 'none stays none');
      eq(speciesTraitMods(spc(), n).length, 2, 'none plays as Hearthkin');
      const j = heroIn(w, null, { species: { evil: 1 } });
      eq(j.species, undefined, 'junk dropped');
      const k = heroIn(w, null, { species: 'Ink Born!' });
      eq(k.species, undefined, 'a bad string dropped');
      eq(speciesTraitMods(base(), u).length, 0, 'flag off: no traits at all');
    },
  },
  {
    name: 'species: the one-time card command picks once (a known id, a hero with none), friends see it in the snapshot',
    fn() {
      const w = createWorld({ seed: 3, content: spc() });
      const e = heroIn(w, null);
      w.enqueue(e.id, { t: 'set_species', species: 'nope' });
      let ev = run(w, 1);
      assert(ev.some((x) => x.type === 'cmd_reject' && x.reason === 'species'), 'an unknown id refused');
      w.enqueue(e.id, { t: 'set_species', species: 'wickfolk' });
      ev = run(w, 1);
      assert(ev.some((x) => x.type === 'species_set' && x.id === e.id && x.species === 'wickfolk'), 'set');
      eq(w.snapshot().entities.find((x) => x.id === e.id).species, 'wickfolk', 'in the snapshot');
      eq(w.saveFields(e.id).species, 'wickfolk', 'in the save');
      w.enqueue(e.id, { t: 'set_species', species: 'inkborn' });
      ev = run(w, 1);
      assert(ev.some((x) => x.type === 'cmd_reject'), 'never twice');
      eq(e.species, 'wickfolk');
      eq(w.internals.data.talentInfo(e).mods.filter((m) => m.src === 'species').map((m) => m.stat).join(','), SPECIES.wickfolk.traits.filter((t) => !t.paused).flatMap((t) => t.mods.map((m) => m.stat)).join(','), 'the traits follow (cache key has the species; a paused trait gives none)');
      const off = createWorld({ seed: 3, content: base() });
      const o = heroIn(off, null);
      off.enqueue(o.id, { t: 'set_species', species: 'wickfolk' });
      assert(run(off, 1).some((x) => x.type === 'cmd_reject'), 'flag off: refused');
    },
  },
  {
    name: 'species hook, Home Fires: a Hearthkin Lantern Stone is ready again in 20 minutes, everyone else 30',
    fn() {
      for (const [sp, min] of [['hearthkin', 20], ['inkborn', 30], [null, 30]]) {
        for (const C of sp === null ? [base()] : [spc()]) {
          const w = createWorld({ seed: 3, content: C });
          const id = w.addPlayer({ name: 'Ann', cls: 'warden', zone: 'world', x: 240, y: 140, lanternStone: true, newHero: true, ...(sp ? { species: sp } : {}) });
          const e = w.get(id);
          w.enqueue(id, { t: 'cast', slot: 8 });
          let evs = run(w, 2);
          assert(evs.some((x) => x.type === 'hearth_start'), `${sp}: the cast starts`);
          evs = run(w, 210);
          const h = evs.find((x) => x.type === 'hearth');
          assert(h, `${sp}: home`);
          eq(e.cd['item:lantern_stone'] - w.tick, min * 60 * 20 - (w.tick - h.tick), `${sp || 'flag off'}: ${min} minutes`);
        }
      }
    },
  },
  {
    name: 'species hook, Quick Fingers: a Pageling gathers and skins in 0.8 of the time; others (and the flag off) as today',
    fn() {
      const ticksFor = (C, sp) => {
        const w = createWorld({ seed: 11, content: C });
        const p = heroIn(w, sp);
        p.prof = { skills: { mining: { v: 50, rank: 2 }, skinning: { v: 50, rank: 2 } }, recipes: [] };
        const tin = w.state.ents.find((e) => e.kind === 'object' && e.node && e.node.gather && e.node.gather.node === 'tin_vein');
        p.zone = tin.zone; p.x = tin.x - 160; p.y = tin.y;
        assert(w.internals.prof.gather(p, tin), 'gather starts');
        const g = p.work.until - p.work.start;
        p.work = null;
        // skinning: the first skinnable foe, dead beside the hero
        const tpl = Object.keys(C.mobs).find((t) => t === 'briar_wolf');
        const mob = w.get(w.spawnMob({ mob: tpl, zone: p.zone, x: Math.floor(p.x / TILE), y: Math.floor((p.y - 1) / TILE), wander: 0 }));
        assert(mob && w.internals.prof.skinOf(mob), `a skinnable foe (${tpl})`);
        mob.dead = true; mob.x = p.x + 64; mob.y = p.y;
        const ok = w.internals.prof.skin(p, mob);
        assert(ok, `skin starts (${sp})`);
        return [g, p.work.until - p.work.start];
      };
      const today = ticksFor(base(), null);
      eq(today[0], 40, 'gather 2 s today'); eq(today[1], 40, 'skin 2 s today');
      const pg = ticksFor(spc(), 'pageling');
      eq(pg[0], 32, 'Pageling gather'); eq(pg[1], 32, 'Pageling skin');
      const hk = ticksFor(spc(), 'hearthkin');
      eq(hk.join(), today.join(), 'Hearthkin as today');
    },
  },
  {
    name: 'species hook, Steady Hands: a Wickfolk craft of a consumable comes out one extra about 10% of the time, never gear, never the random stream',
    fn() {
      const C0 = base();
      const P = C0.professions;
      const pot = Object.values(P.recipes).find((r) => (C0.items[r.makes.item] || {}).kind === 'consumable' && r.makes.qty === 1);
      const gear = Object.values(P.recipes).find((r) => ['weapon', 'armor'].includes((C0.items[r.makes.item] || {}).kind));
      const craftN = (C, sp, r, n) => {
        const w = createWorld({ seed: 9, content: C });
        const p = heroIn(w, sp);
        p.prof = { skills: { [r.prof]: { v: 300, rank: 5 } }, recipes: [r.id] };
        p.bag = []; p.bags = [null, null, null, null];
        for (const [item, k] of r.reagents) for (let left = k * n; left > 0; left -= 20) bagAdd(p, item, Math.min(20, left), null, C);
        const before = JSON.stringify([w.state.prof && w.state.prof.rng, w.internals.rng ? w.internals.rng.state : null]);
        w.enqueue(p.id, { t: 'prof_craft', recipe: r.id, qty: n });
        const ev = run(w, Math.ceil(n * (P.craftSec * 20 + 2)) + 40);
        const made = ev.filter((x) => x.type === 'inventory' && x.kind === 'craft' && x.id === p.id).reduce((a, x) => a + x.qty, 0);
        return { made, crafts: ev.filter((x) => x.type === 'inventory' && x.kind === 'craft').length, rng: before, rngAfter: JSON.stringify([w.state.prof && w.state.prof.rng, w.internals.rng ? w.internals.rng.state : null]) };
      };
      const N = 60;
      const t = craftN(C0, null, pot, N), h = craftN(spc(), 'hearthkin', pot, N), wk = craftN(spc(), 'wickfolk', pot, N);
      eq(t.crafts, N, 'all crafts done'); eq(t.made, N * pot.makes.qty, 'today: no extra');
      eq(h.made, t.made, 'Hearthkin: no extra');
      const extra = wk.made - N * pot.makes.qty;
      assert(extra >= 1 && extra <= 15, `Wickfolk: about 10% extra (${extra} of ${N})`);
      eq(wk.rngAfter, h.rngAfter, 'the world and professions random streams moved exactly as a Hearthkin\'s');
      const g = craftN(spc(), 'wickfolk', gear, 12);
      eq(g.made, 12 * gear.makes.qty, 'gear: never an extra');
    },
  },
  {
    name: 'species hook, Well-Read: with an Inkborn in the copy the slab lights its first letter one wrong word sooner',
    fn() {
      const DOOR = 'barrow_thirteenth';
      const litAt = (C, sp, tries) => {
        const w = createWorld({ seed: 4, content: C, day: 1 });
        const p = heroIn(w, sp, { level: 12, gearMode: 'design' });
        const zid = w.internals.dungeons.enter(p, 'barrow');
        const Z = w.content.zones[zid];
        p.zone = zid; p.x = Z.arrival[0] * TILE + 128; p.y = (Z.arrival[1] + 1) * TILE - 16;
        run(w, 23);
        const d = w.state.copies[zid].wd[DOOR];
        assert(d, 'the copy has its door');
        d.tries = tries;
        return w.internals.wordDoors.publicOf(w.get(d.slab)).wdoor.lit.length;
      };
      assert(WORD_DOORS[DOOR], 'the Barrow door');
      eq(litAt(base(), null, 1), 0, 'today: nothing lit after one wrong word');
      eq(litAt(base(), null, 2), 1, 'today: the first letter after two');
      eq(litAt(spc(), 'hearthkin', 1), 0, 'Hearthkin as today');
      eq(litAt(spc(), 'inkborn', 1), 1, 'Inkborn: the first letter after one');
      eq(litAt(spc(), 'inkborn', 0), 0, 'never before a wrong word');
      eq(litAt(base(), null, 1), 0, 'flag off with no species');
    },
  },
  {
    name: 'species: the traits are sized like one talent point (combat mul 0.95 to 1.05, add at most 0.08), every mod key is read by the sim',
    fn() {
      const known = new Set(['damageTaken', 'resist', 'dodge', 'damageDone', 'hpRegenPct', 'speed', 'stoneCooldown', 'gatherTime', 'craftExtra', 'wdoorFirst']);
      for (const id of SPECIES_IDS) {
        const s = SPECIES[id];
        eq(s.traits.length, 2, `${id}: two traits`);
        eq(s.traits.filter((t) => t.kind === 'combat').length, 1, `${id}: one combat trait`);
        for (const t of s.traits) for (const m of t.mods) {
          assert(known.has(m.stat), `${id}: ${m.stat} is a key the sim reads`);
          if (t.kind === 'combat') {
            if (m.mul != null) assert(m.mul >= 0.95 && m.mul <= 1.05, `${id} ${m.stat} mul ${m.mul}`);
            if (m.add != null) assert(Math.abs(m.add) <= 0.08, `${id} ${m.stat} add ${m.add}`);
          }
        }
      }
    },
  },
];
