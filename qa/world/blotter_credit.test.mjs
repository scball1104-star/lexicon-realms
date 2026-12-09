// The Blotter torn in two is one foe (lane blottercredit, BACKLOG 73; Scott's q_blotter_split_credit default, 2026-12-08:
// "Yes, wait: death line, loot, clear and quest credit fire when the last body dies"). Before this lane the first body to
// fall fired the Blotter's death line, its boss loot (dloot), the dungeon clear count and quest credit while the Other Half
// was still fighting. Now they fire once, when the last body falls, whichever order; the Other Half keeps its own kill
// (its XP and junk); a wipe or leash with the first body down starts the whole fight over with no credit; every party
// member near the kill gets the credit once (the host's sim is the only sim, docs/NET.md, so a guest's save and events
// are these). Sim only, on the cap 40 copy of the content (qa/world/_cap40.mjs).
import { assert, eq } from './_harness.mjs';
import { contentOnly, run } from './_cap40.mjs';
import { createWorld } from '../../src/sim/index.js';
import { STACKS_DOOR } from '../../tools/maps/zone_keepers_terrace.mjs';

const SUB = 16, TILE = 256;
const QID = 'kt_read_nothing_twice', BLOT = 1;   // its objective 1: kill ss_blotter
const mobsIn = (w, zid, tpl) => w.state.ents.filter((e) => e.kind === 'mob' && e.zone === zid && !e.dead && (!tpl || e.template === tpl));

/** n heroes (one party when n > 1) in one Sealed Stacks copy, the Blotter pulled alone and torn in two. */
function rig(n = 1, seed = 5) {
  const pend = [];
  const w = createWorld({ seed, content: contentOnly('keepers_terrace'), systems: [{ tick() { for (const fn of pend.splice(0)) fn(); } }] });
  const CLS = ['warden', 'mender', 'scribe', 'wayfinder'];
  const ids = [];
  for (let i = 0; i < n; i++) {
    ids.push(w.addPlayer({ name: `Hero${i}`, cls: CLS[i % 4], zone: 'keepers_terrace', x: STACKS_DOOR.out[0], y: STACKS_DOOR.out[1], level: 40, gearMode: 'design',
      ...(n > 1 ? { party: 3 } : {}), quests: { [QID]: { state: 'active', counts: [0, 0, 0, 0] } } }));
  }
  w.enqueue(ids[0], { t: 'delve_enter', door: 'sealed_stacks' });
  run(w, 3);
  const H = ids.map((id) => w.get(id)), p = H[0];
  assert(/^sealed_stacks#/.test(p.zone), `in a copy (${p.zone})`);
  const m = mobsIn(w, p.zone, 'ss_blotter')[0];
  for (const x of mobsIn(w, p.zone)) if (x !== m) w.internals.combat.kill(x, p);
  run(w, 1);
  p.x = m.x; p.y = m.y + 40 * SUB;
  H.slice(1).forEach((f, i) => { f.zone = p.zone; f.x = m.x + (i + 1) * 2 * TILE; f.y = m.y + 3 * TILE; });
  for (const h of H) h.hp = h.hpMax;
  m.threat[p.id] = 100; w.internals.ai.engage(m, p, false); run(w, 2);
  m.hp = Math.round(m.hpMax * 0.49);
  const evs = run(w, 3);
  assert(evs.some((e) => e.type === 'boss_mech' && e.kind === 'split'), 'it tears in two');
  const half = mobsIn(w, p.zone, 'ss_blotter_half')[0];
  assert(half, 'the Other Half');
  const slay = (who) => { for (const h of H) h.hp = h.hpMax; who.tagger = p.id; pend.push(() => w.internals.combat.dealDamage(p, who, who.hp + 99999, { ability: 'test', school: 'physical', canCrit: false })); return run(w, 20); };
  const clears = (h) => ((h.dungeons || {}).clears || {}).ss_blotter || 0;
  const qc = (h) => h.quests[QID].counts[BLOT];
  const slain = () => ((w.state.copies[p.zone] || {}).slain || {}).ss_blotter || 0;
  return { w, H, p, m, half, slay, clears, qc, slain, pend };
}
const bossDeaths = (ev) => ev.filter((e) => e.type === 'boss' && e.kind === 'death' && e.template === 'ss_blotter');
const dloots = (ev) => ev.filter((e) => e.type === 'dloot' && e.boss === 'ss_blotter');
/** The credit events in order, short: what the done file shows as the new order. */
const order = (ev) => ev.filter((e) => (e.type === 'death' && e.kind === 'mob') || (e.type === 'boss' && e.kind === 'death') || e.type === 'dloot' || (e.type === 'loot' && e.from != null))
  .map((e) => (e.type === 'death' ? `death ${e.template}` : e.type === 'boss' ? 'boss death line' : e.type === 'dloot' ? 'dloot' : `loot from ${e.from}`));

function noCredit(t, H, ev, what) {
  eq(bossDeaths(ev).length, 0, `${what}: no Blotter death line`);
  eq(dloots(ev).length, 0, `${what}: no Blotter boss loot`);
  for (const h of H) { eq(t.clears(h), 0, `${what}: no clear for ${h.name}`); eq(t.qc(h), 0, `${what}: no quest credit for ${h.name}`); }
  eq(t.slain(), 0, `${what}: not counted slain in the copy`);
}
function oneCredit(t, H, ev, what) {
  // the boss death event goes out once per hero who shares the kill (dungeons.js onKill runs per hero, every boss, before
  // this lane too; the half-first order below shows the same count), so a party of n sees n of them at the same tick
  const bd = bossDeaths(ev);
  eq(bd.length, H.length, `${what}: one Blotter death event per hero sharing the kill`);
  assert(bd.every((e) => e.tick == null || e.tick === bd[0].tick), `${what}: all at one moment`);
  assert(/flat and dry/.test(bd[0].text || ''), `${what}: the Blotter's own death line (${bd[0].text})`);
  eq(bd[0].id, t.m.id, `${what}: the death line names the Blotter`);
  for (const h of H) {
    eq(dloots(ev).filter((e) => e.id === h.id).length, 1, `${what}: one boss loot roll for ${h.name}`);
    eq(t.clears(h), 1, `${what}: one clear for ${h.name}`);
    eq(t.qc(h), 1, `${what}: one quest credit for ${h.name}`);
  }
  eq(t.slain(), 1, `${what}: counted slain once in the copy`);
}

export const tests = [
  {
    name: 'blotter credit: the Blotter falls first, the Other Half last: nothing until the last body; then the half`s own kill, the death line, boss loot, the clear and quest credit, once',
    fn() {
      const t = rig();
      const ev1 = t.slay(t.m);
      assert(t.m.dead && !t.half.dead, 'the Blotter is down, the Other Half fights on');
      assert(t.m.splitHeld, 'its credit is held');
      noCredit(t, t.H, ev1, 'first body down');
      const ev2 = t.slay(t.half);
      oneCredit(t, t.H, ev2, 'last body down');
      eq(order(ev2).join(' | '), `death ss_blotter_half | loot from ${t.half.id} | boss death line | dloot | loot from ${t.m.id}`, 'the new order');
      assert(ev2.some((e) => e.type === 'xp' && e.template === 'ss_blotter_half'), 'the Other Half`s own kill XP');
      eq(t.m.splitHeld, null, 'nothing held now');
      const ev3 = run(t.w, 200);
      eq(bossDeaths(ev3).length + dloots(ev3).length, 0, 'no second credit later');
      oneCredit(t, t.H, ev2, 'still one');
    },
  },
  {
    name: 'blotter credit: the Other Half falls first, the Blotter last: the credit fires at the Blotter, once (the old order, unchanged)',
    fn() {
      const t = rig();
      const ev1 = t.slay(t.half);
      assert(t.half.dead && !t.m.dead, 'the Other Half is down, the Blotter fights on');
      noCredit(t, t.H, ev1, 'the half down');
      assert(order(ev1).join(' | ') === `death ss_blotter_half | loot from ${t.half.id}`, `the half's own kill only (${order(ev1).join(' | ')})`);
      const ev2 = t.slay(t.m);
      oneCredit(t, t.H, ev2, 'the Blotter down');
      eq(order(ev2).join(' | '), `death ss_blotter | boss death line | dloot | loot from ${t.m.id}`, 'the order');
      eq(bossDeaths(run(t.w, 200)).length, 0, 'no second credit later');
    },
  },
  {
    name: 'blotter credit: a wipe with the Blotter down and the Other Half up starts the whole fight over (the Blotter stands up whole, the half goes, no credit); the next kill credits once',
    fn() {
      const t = rig(2);
      t.slay(t.m);
      assert(t.m.dead && !t.half.dead && t.m.splitHeld, 'mid split: the Blotter down, its credit held');
      // the party wipes
      const pend = t.pend;
      pend.push(() => { for (const h of t.H) w2kill(t, h); });
      const ev = run(t.w, 20 * 20);
      assert(ev.some((e) => e.type === 'evade' && e.id === t.half.id), 'the Other Half evades');
      assert(!t.m.dead && t.m.hp === t.m.hpMax, `the Blotter stands up whole (${t.m.hp}/${t.m.hpMax})`);
      eq(Math.round(t.m.x), Math.round(t.m.spawn.x), 'at home'); eq(Math.round(t.m.y), Math.round(t.m.spawn.y), 'at home');
      eq(t.m.splitHeld, null, 'no credit held');
      assert(ev.some((e) => e.type === 'boss' && e.kind === 'reset' && e.id === t.m.id), 'a boss reset');
      eq(mobsIn(t.w, t.p.zone, 'ss_blotter_half').length, 0, 'the Other Half is gone');
      assert(!t.w.get(t.half.id), 'removed from the world');
      noCredit(t, t.H, ev, 'the wipe');
      // a fresh fight: pull again, tear it, kill both; one credit
      for (const h of t.H) if (h.dead) { h.dead = false; h.respawnAt = null; h.deathWait = null; }
      for (const h of t.H) { h.zone = t.p.zone; h.hp = h.hpMax; }
      t.p.x = t.m.x; t.p.y = t.m.y + 40 * SUB; t.H[1].x = t.m.x + 2 * TILE; t.H[1].y = t.m.y + 3 * TILE;
      t.m.threat[t.p.id] = 100; t.w.internals.ai.engage(t.m, t.p, false); run(t.w, 2);
      assert(!t.m.auras.some((a) => a.id === 'bf_torn'), 'whole again: not torn');
      t.m.hp = Math.round(t.m.hpMax * 0.49);
      const evs = run(t.w, 3);
      assert(evs.some((e) => e.type === 'boss_mech' && e.kind === 'split'), 'it tears in two again');
      const half2 = mobsIn(t.w, t.p.zone, 'ss_blotter_half')[0];
      assert(half2 && half2.id !== t.half.id, 'a new Other Half');
      const e1 = t.slay(t.m);
      noCredit(t, t.H, e1, 'first body again');
      const e2 = t.slay(half2);
      eq(bossDeaths(e2).length, t.H.length, 'one death event per hero sharing the kill');
      for (const h of t.H) { eq(t.clears(h), 1, `one clear for ${h.name}`); eq(t.qc(h), 1, `one quest credit for ${h.name}`); }
    },
  },
  {
    name: 'blotter credit: a wipe while both halves stand is the old boss reset (the half goes, no credit)',
    fn() {
      const t = rig(2);
      t.pend.push(() => { for (const h of t.H) w2kill(t, h); });
      const ev = run(t.w, 20 * 20);
      assert(ev.some((e) => e.type === 'boss' && e.kind === 'reset' && e.id === t.m.id), 'a boss reset');
      assert(!t.m.dead && t.m.hp === t.m.hpMax, 'the Blotter whole');
      eq(mobsIn(t.w, t.p.zone, 'ss_blotter_half').length, 0, 'the Other Half is gone');
      noCredit(t, t.H, ev, 'the wipe');
    },
  },
  {
    name: 'blotter credit: co-op, a party of four: nothing at the first body; at the last body every member near it gets one boss loot roll, one clear and one quest credit, and their saves carry it',
    fn() {
      for (const first of ['blotter', 'half']) {
        const t = rig(4, 7);
        const [a, b] = first === 'blotter' ? [t.m, t.half] : [t.half, t.m];
        const ev1 = t.slay(a);
        if (first === 'blotter') noCredit(t, t.H, ev1, `${first} first: first body`);
        const ev2 = t.slay(b);
        oneCredit(t, t.H, ev2, `${first} first: last body`);
        for (const h of t.H) {
          const s = t.w.saveFields(h.id);   // what a host's save of a guest hero carries (docs/NET.md)
          eq(((s.dungeons || {}).clears || {}).ss_blotter, 1, `${h.name}'s save: one clear`);
          eq((s.quests || {})[QID] ? s.quests[QID].counts[BLOT] : h.quests[QID].counts[BLOT], 1, `${h.name}: one quest credit`);
        }
      }
    },
  },
];
function w2kill(t, h) { if (!h.dead) t.w.internals.combat.kill(h, t.half && !t.half.dead ? t.half : t.m); }
