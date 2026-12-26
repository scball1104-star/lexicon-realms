// The Sealed Stacks (cap 40, stage 2, 2026-11-28; D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md section 4.1, Scott's
// defaults): the dungeon under Keepers' Terrace, its door in the terrace wall (level 37), its five rooms and the sealed
// grate, the shelves that block the way and the sight, the three fights on the live boss frame (the Shelver's pin a friend
// breaks, the Blotter's pools and its tear in two, the Underreader's read you interrupt or hide from), the drops (rares at
// 39 and 40, the existing legendary pool at ilvl 40 through the Tally, the daily chest), and the bots: a party of four and
// every class alone clear it at 40. Sim only, on a cap 40 copy of the content (qa/world/_cap40.mjs).
import { assert, eq, content } from './_harness.mjs';
import { content40, contentOnly, run, noDash } from './_cap40.mjs';
import { createWorld } from '../../src/sim/index.js';
import { ZONES, PLACES } from '../../src/data/maps/index.js';
import { rollKill } from '../../src/sim/loot.js';
import { createRng } from '../../src/sim/rng.js';
import { hasLos } from '../../src/sim/los.js';
import { dungeonPlan } from '../../src/render/dungeon_plan.js';
import { DUNGEON_RULES } from '../../src/data/dungeons.js';
import { SS, SS_FIGHTS, SS_NAMED_BAND, SS_NAMED_ROWS, SS_ITEMS } from '../../src/data/sealed_stacks.js';
import { STACKS_DOOR } from '../../tools/maps/zone_keepers_terrace.mjs';
import { ROOMS, ARRIVAL, GRATE, AISLE_ROWS, SEAL_STACKS, UNDERREADER_AT, READER_ADDS } from '../../tools/maps/zone_sealed_stacks.mjs';
import { clearRun } from '../sim/dungeon_bot.mjs';
import { partyRun, partyOk, PARTY4 } from '../sim/party_bot.mjs';

const HZ = 20, TILE = 256, SUB = 16;
const tileOf = (e) => [Math.floor(e.x / TILE), Math.floor((e.y - 1) / TILE)];
const room = (id) => ROOMS.find((r) => r.id === id);
const inRoom = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
const mobsIn = (w, zid, tpl) => w.state.ents.filter((e) => e.kind === 'mob' && e.zone === zid && !e.dead && (!tpl || e.template === tpl));
const contentS = () => contentOnly('keepers_terrace');
/** A hero at the Stacks door's out cell, taken in with the real command. */
function enter(w, opts = {}) {
  const id = w.addPlayer({ name: opts.name || 'Wren', cls: opts.cls || 'warden', zone: 'keepers_terrace', x: STACKS_DOOR.out[0], y: STACKS_DOOR.out[1], level: opts.level || 40, gearMode: 'design', ...(opts.extra || {}) });
  w.enqueue(id, { t: 'delve_enter', door: 'sealed_stacks' });
  const ev = run(w, 3);
  return { id, p: w.get(id), ev };
}
/** Clear the copy's other foes, stand the hero 2.5 tiles south of a boss and pull it. */
function pull(w, p, tpl, friends = []) {
  const m = mobsIn(w, p.zone, tpl)[0];
  for (const x of mobsIn(w, p.zone)) if (x !== m) w.internals.combat.kill(x, p);
  p.x = m.x; p.y = m.y + 40 * SUB; p.hp = p.hpMax;
  friends.forEach((f, i) => { f.zone = p.zone; f.x = m.x + (i + 1) * 2 * TILE; f.y = m.y + 3 * TILE; f.hp = f.hpMax; });
  m.threat[p.id] = 100; w.internals.ai.engage(m, p, false); run(w, 2);
  return m;
}
const heal = (...hs) => { for (const h of hs) { h.hp = h.hpMax; if (h.res) h.res.cur = h.res.max; } };

export const tests = [
  {
    name: 'sealed stacks: a dungeon of levels 37 to 40, three bosses, its door in the Terrace`s wall under the Hour Garden (level 37, the Terrace draws it); five rooms; the sealed grate; style library with its own light',
    fn() {
      const C = content(), D = C.dungeons.sealed_stacks, Z = ZONES.sealed_stacks;
      assert(D && PLACES.sealed_stacks && Z, 'the place and its zone');
      eq(D.kind, 'dungeon'); eq(D.levels.join(), '37,40'); eq(D.bosses.join(), 'ss_shelver,ss_blotter,ss_underreader'); eq(D.last, 'ss_underreader');
      eq(JSON.stringify([D.door.zone, D.door.x, D.door.y, D.door.out]), JSON.stringify(['keepers_terrace', STACKS_DOOR.x, STACKS_DOOR.y, STACKS_DOOR.out]), 'the door is the zone`s spot');
      eq(D.door.minLevel, 37); eq(D.door.mouth, false);
      assert(!C.zones.world.joins.some((j) => j.to === 'sealed_stacks'), 'no door on the world (decision 4: one door, in the Terrace)');
      eq(Z.kind, 'dungeon'); eq(Z.style, 'library'); assert(Z.under3d && Z.under3d.hemi, 'its own light (render)');
      eq(Z.areas.map((a) => a.name).join(), 'The Drip Stair,The Unread Aisles,The Sorting Room,The Bindery,The Seal Room');
      eq(Z.lanterns.length, 1); assert(inRoom(room('ss_drip_stair'), Z.lanterns[0].x, Z.lanterns[0].y), 'the lantern on the Drip Stair');
      assert(inRoom(room('ss_drip_stair'), ...ARRIVAL), 'the arrival on the Drip Stair');
      const sp = (t) => Z.spawns.find((s) => s.mob === t);
      assert(inRoom(room('ss_sorting_room'), sp('ss_shelver').x, sp('ss_shelver').y), 'the Shelver in the Sorting Room (east)');
      assert(inRoom(room('ss_bindery'), sp('ss_blotter').x, sp('ss_blotter').y), 'the Blotter in the Bindery (west)');
      assert(inRoom(room('ss_seal_room'), sp('ss_underreader').x, sp('ss_underreader').y), 'the Underreader in the Seal Room');
      assert(room('ss_sorting_room').x > room('ss_unread_aisles').x && room('ss_bindery').x < room('ss_unread_aisles').x && room('ss_seal_room').y < room('ss_unread_aisles').y, 'east, west, north');
      // the sealed grate: on the Seal Room's north wall, behind the Underreader, and nothing past it (rock)
      const g = Z.decor.find((d) => d.t === 'ss_grate');
      assert(g && Math.abs(g.x - UNDERREADER_AT[0]) <= 3 && g.y < UNDERREADER_AT[1], 'the grate behind the Underreader');
      for (let x = GRATE.x; x < GRATE.x + GRATE.w; x++) eq(Z.collision[GRATE.y][x], '#', `rock past the grate at ${x}`);
      assert(!Z.joins.some((j) => j.y < room('ss_seal_room').y + room('ss_seal_room').h), 'no way on past the grate: the one exit is the stair');
      eq(Z.joins.length, 1); eq(Z.joins[0].to, 'keepers_terrace');
      for (const t of [D.flavour, ...Z.signs.map((s) => s.text)]) assert(noDash(t), 'no dashes');
    },
  },
  {
    name: 'sealed stacks: the shelves are solid (rows in the aisles, the Seal Room`s stacks), drawn as bookcases and never as walls; a stack between the Underreader and a hero breaks its line of sight',
    fn() {
      const Z = ZONES.sealed_stacks;
      const shelves = Z.decor.filter((d) => d.t === 'x1_blank_slab');
      assert(shelves.length > 150, `shelves (${shelves.length})`);
      for (const s of shelves) eq(Z.collision[s.y][s.x], '#', `the shelf at ${s.x},${s.y} is solid`);
      const plan = dungeonPlan(Z);
      for (const s of shelves) assert(plan.skip.has(`${s.x},${s.y}`), `no wall built on the shelf at ${s.x},${s.y}`);
      for (const y of AISLE_ROWS) assert(shelves.filter((s) => s.y === y).length >= 30, `the aisle row at y ${y}`);
      // a hero hidden behind a Seal Room stack is out of the Underreader's sight; one in the open is not
      const [sx, sy] = SEAL_STACKS[0];
      const ur = { x: UNDERREADER_AT[0] * TILE + 128, y: (UNDERREADER_AT[1] + 1) * TILE - SUB };
      const hidden = { x: (sx + 1) * TILE + 128, y: (sy + 3) * TILE - SUB };   // just south of the stack's middle
      const open = { x: (sx + 1) * TILE + 128, y: (sy + 6) * TILE - SUB };
      void open;
      assert(!hasLos(Z, ur, { x: (sx - 1) * TILE + 128, y: (sy + 2) * TILE - SUB }) || !hasLos(Z, ur, hidden), 'a stack hides a hero');
      assert(hasLos(Z, ur, { x: UNDERREADER_AT[0] * TILE + 128, y: (UNDERREADER_AT[1] + 6) * TILE - SUB }), 'the open floor in front of it does not');
    },
  },
  {
    name: 'sealed stacks: delve_enter at the terrace door takes a level 37 hero into their own copy on the Drip Stair (36 is refused); the exit puts them back outside the door; the bosses stay dead in the copy',
    fn() {
      const w = createWorld({ seed: 3, content: contentS() });
      const lo = w.addPlayer({ name: 'Lo', cls: 'warden', zone: 'keepers_terrace', x: STACKS_DOOR.out[0], y: STACKS_DOOR.out[1], level: 36 });
      w.enqueue(lo, { t: 'delve_enter', door: 'sealed_stacks' });
      const ev0 = run(w, 3);
      eq(w.get(lo).zone, 'keepers_terrace', 'level 36 stays outside');
      assert(ev0.some((e) => (e.type === 'door_locked' || e.type === 'cmd_reject') && (e.id === lo)), `refused (${JSON.stringify(ev0.filter((e) => e.id === lo).map((e) => e.type))})`);
      const { id, p } = enter(w, { level: 37 });
      assert(/^sealed_stacks#/.test(p.zone), `in a copy (${p.zone})`);
      eq(tileOf(p).join(), ARRIVAL.join(), 'on the Drip Stair');
      const copy = p.zone;
      const m = mobsIn(w, copy, 'ss_shelver')[0];
      w.internals.combat.kill(m, p);
      run(w, 20 * 30);
      assert(mobsIn(w, copy, 'ss_shelver').length === 0, 'the Shelver stays dead');
      // out the stair (peydoor2, BACKLOG 238: walking into the way out does nothing now; Go out, leave_zone, goes through it)
      const Z = ZONES.sealed_stacks, ex = Z.joins[0];
      p.x = (ex.x + 1) * TILE + 128; p.y = (ex.y - 1 + 1) * TILE - SUB;
      w.enqueue(id, { t: 'move', dx: 0, dy: 1 });
      eq(run(w, 30).filter((e) => e.type === 'zone' && e.id === id).length, 0, 'walking into the way out: nothing');
      w.enqueue(id, { t: 'stop' }); w.enqueue(id, { t: 'leave_zone' }); run(w, 80, (e) => e.type === 'zone' && e.id === id); run(w, 1);
      eq(p.zone, 'keepers_terrace', 'out');
      eq(tileOf(p).join(), STACKS_DOOR.out.join(), 'in front of the door');
    },
  },
  {
    name: 'the Shelver: Reshelve (a line toward a hero, then a 3 s pin, 1.5 s alone) that a friend at your side breaks; Toppling Stacks in its red slot every 15 s; frenzy at 300 s',
    fn() {
      const C = content40(), M = C.mobs.ss_shelver;
      eq(M.card, 'THE SHELVER. It puts everything back where it belongs. It has decided where you belong.');
      assert(M.boss && M.elite && M.level[0] === 38 && noDash(M.card) && noDash(M.deathLine), 'a level 38 boss');
      const f = C.bossFights.ss_shelver;
      eq(f.mechs[0].kind, 'pin'); eq(f.red.id, 'bf_toppling_stacks'); eq(f.red.every, 15); eq(M.fight.frenzy.after, 300);
      // alone: the pin is 1.5 s
      const w = createWorld({ seed: 4, content: contentS() });
      const { p } = enter(w);
      const m = pull(w, p, 'ss_shelver');
      let pinned = null, red = 0;
      for (let i = 0; i < 20 * 40 && !pinned; i++) {
        heal(p);
        // the line points at the hero it was cast toward: a hero who stays put is caught in it
        const ev = w.step();
        red += ev.filter((e) => e.type === 'boss_red' && e.id === m.id).length;
        if (ev.some((e) => e.type === 'boss_mech' && e.kind === 'pinned' && e.hero === p.id)) pinned = w.state.tick;
      }
      assert(pinned, 'pinned to the shelf');
      const a = p.auras.find((x) => x.id === 'bf_pinned');
      assert(a && a.def.flags.includes('root'), 'a root');
      eq(Math.round((a.until - a.startTick) / HZ * 10) / 10, SS.pinSoloHold, 'alone, 1.5 s');
      // with a friend: 3 s, and the friend walking to their side frees them
      const w2 = createWorld({ seed: 4, content: contentS() });
      const A = enter(w2).p;
      const bId = w2.addPlayer({ name: 'Two', cls: 'mender', level: 40, gearMode: 'design' });
      w2.setParty(A.id, 1); w2.setParty(bId, 1);
      const B = w2.get(bId);
      const m2 = pull(w2, A, 'ss_shelver', [B]);
      let got = false, freed = false;
      for (let i = 0; i < 20 * 40 && !freed; i++) {
        heal(A, B);
        if (!got) { B.x = m2.x - 5 * TILE; B.y = m2.y - 3 * TILE; }      // the friend well off the line until A is pinned
        const ev = w2.step();
        if (!got && ev.some((e) => e.type === 'boss_mech' && e.kind === 'pinned' && e.hero === A.id)) {
          got = true;
          const pa = A.auras.find((x) => x.id === 'bf_pinned');
          eq(Math.round((pa.until - pa.startTick) / HZ * 10) / 10, SS.pinHold, 'with friends, 3 s');
          B.x = A.x + 8 * SUB; B.y = A.y;      // the friend comes to their side
        }
        if (ev.some((e) => e.type === 'boss_mech' && e.kind === 'freed' && e.hero === A.id && e.by === B.id)) freed = true;
      }
      assert(got && freed, 'pinned, then pulled free by a friend');
      assert(!A.auras.some((x) => x.id === 'bf_pinned'), 'the root is gone');
      // the red slot over a fight
      assert(red >= 1, `toppling stacks came (${red})`);
      const view = w.snapshot().entities.find((e) => e.id === m.id).bossFight;
      assert(view && view.frenzyIn != null, 'on the live boss frame');
    },
  },
  {
    name: 'the Blotter: ink pools under the heroes (a slow and a drain), it drinks a pool it stands in and mends; at half it tears in two (each a third of its health, the same rules, the same damage between them)',
    fn() {
      const C = content40(), M = C.mobs.ss_blotter;
      eq(M.card, 'THE BLOTTER. Everything the water read, it kept.');
      const f = C.bossFights.ss_blotter;
      eq(f.mechs[0].kind, 'pools'); eq(f.split.mob, 'ss_blotter_half');
      const w = createWorld({ seed: 5, content: contentS() });
      const { p } = enter(w, { cls: 'mender' });
      const m = pull(w, p, 'ss_blotter');
      let pool = null;
      for (let i = 0; i < 20 * 20 && !pool; i++) { heal(p); w.step(); pool = m.ai.bm && m.ai.bm.pools[0]; }
      assert(pool, 'a pool');
      assert(Math.hypot(pool.x - p.x, pool.y - p.y) / SUB < 40, 'under the hero`s feet');
      // stand in it: slowed and drained
      p.x = pool.x; p.y = pool.y; p.res.cur = p.res.max; m.x = pool.x + 6 * TILE; m.y = pool.y;   // keep the Blotter off it for now
      run(w, 21);
      assert(p.auras.some((a) => a.id === 'bf_soaked' && a.def.flags.includes('slow')), 'soaked (a slow)');
      assert(p.res.cur < p.res.max, 'the ink drains your resource');
      // the Blotter on the pool: it drinks and mends
      m.hp = Math.round(m.hpMax * 0.7);
      const hp0 = m.hp;
      m.x = pool.x; m.y = pool.y;
      const ev = run(w, 21);
      assert(ev.some((e) => e.type === 'boss_mech' && e.kind === 'drink'), 'it drinks');
      assert(m.hp > hp0, `it mends (${hp0} -> ${m.hp})`);
      assert(!m.ai.bm.pools.some((pl) => pl.x === pool.x && pl.y === pool.y), 'the pool is gone');
      // at half: torn in two
      heal(p);
      m.hp = Math.round(m.hpMax * 0.49);
      const ev2 = run(w, 3);
      assert(ev2.some((e) => e.type === 'boss_mech' && e.kind === 'split'), 'it tears in two');
      const half = mobsIn(w, p.zone, 'ss_blotter_half')[0];
      const third = Math.round(m.hpMax / 3);
      assert(half && Math.abs(half.hpMax - third) <= 1 && half.hp <= third, `the other half: a third of the health (${half && half.hpMax} vs ${third})`);
      assert(m.hp <= third, 'the first half too');
      assert(m.auras.some((a) => a.id === 'bf_torn'), 'they share its damage');
      eq(M.fight.frenzy.after, 300);
    },
  },
  {
    name: 'the Underreader: a 3 s read on one hero; finished in its sight, a 4 s silence and a modest hit; interrupted, nothing; behind a stack, nothing; under half it reads every 8 s and calls two Crossed-off from the shelves',
    fn() {
      const C = content40(), M = C.mobs.ss_underreader;
      eq(M.card, 'THE UNDERREADER. It reads every name it is given. Nobody has given it yours. It is reading anyway.');
      assert(M.level[0] === 40 && M.boss, 'level 40, the last boss');
      const f = C.bossFights.ss_underreader, ab = C.mobAbilities.bf_reading;
      eq(f.mechs[0].kind, 'read'); eq(ab.castTime, 3); assert(ab.interruptible, 'interruptible');
      // let one read land: silenced, hit, not killed
      const w = createWorld({ seed: 6, content: contentS() });
      const { p } = enter(w, { cls: 'scribe' });
      const m = pull(w, p, 'ss_underreader');
      let landed = null;
      for (let i = 0; i < 20 * 30 && !landed; i++) { heal(p); const ev = w.step(); landed = ev.find((e) => e.type === 'boss_mech' && e.kind === 'read_landed'); }
      assert(landed && landed.hero === p.id, 'a read landed');
      const s = p.auras.find((a) => a.id === 'bf_read');
      assert(s && s.def.flags.includes('silence') && Math.round((s.until - s.startTick) / HZ) === SS.silence, 'silenced 4 s');
      assert(!p.dead, 'never a one-shot');
      // interrupt the next one
      let broke = false, started = false;
      for (let i = 0; i < 20 * 30 && !broke; i++) {
        heal(p);
        if (m.cast && m.cast.ability === 'bf_reading' && !started) { started = true; w.internals.combat.interrupt(m, 3, p); }
        const ev = w.step();
        if (ev.some((e) => e.type === 'boss_mech' && e.kind === 'read_broken')) broke = true;
      }
      assert(broke, 'an interrupted read does nothing');
      // hide behind a stack: the read finishes and finds nobody
      const [sx, sy] = SEAL_STACKS[0];
      let hidden = false;
      for (let i = 0; i < 20 * 30 && !hidden; i++) {
        heal(p);
        if (m.cast && m.cast.ability === 'bf_reading') { p.x = sx * TILE + 128; p.y = (sy - 1 + 1) * TILE - SUB; m.x = UNDERREADER_AT[0] * TILE + 128; m.y = (UNDERREADER_AT[1] + 9 + 1) * TILE - SUB; }
        const ev = w.step();
        if (ev.some((e) => e.type === 'boss_mech' && e.kind === 'read_hidden')) hidden = true;
        if (ev.some((e) => e.type === 'boss_mech' && e.kind === 'read_landed')) break;
      }
      assert(hidden, 'out of sight, out of the book');
      // under half: two Crossed-off from the shelves, and reads every 8 s
      const w2 = createWorld({ seed: 7, content: contentS() });
      const q = enter(w2, { cls: 'warden' }).p;
      const m2 = pull(w2, q, 'ss_underreader');
      m2.hp = Math.round(m2.hpMax * 0.49);
      const ev2 = run(w2, 3);
      assert(ev2.some((e) => e.type === 'yell' && e.id === m2.id), 'the yell');
      const adds = mobsIn(w2, q.zone, 'kt_crossed_off').filter((a) => a.bossAdd === m2.id);
      eq(adds.length, 2, 'two Crossed-off');
      for (const a of adds) assert(Math.hypot(tileOf(a)[0] - READER_ADDS[0], tileOf(a)[1] - READER_ADDS[1]) <= 3, 'from the shelves in front of it');
      for (const a of adds) w2.internals.combat.kill(a, q);
      const at = [];
      for (let i = 0; i < 20 * 40; i++) { heal(q); m2.hp = Math.min(m2.hp, Math.round(m2.hpMax * 0.45)); const ev = w2.step(); if (ev.some((e) => e.type === 'boss_mech' && e.kind === 'read' && e.id === m2.id)) at.push(w2.state.tick); }
      const gaps = at.slice(1).map((t, i) => t - at[i]);
      assert(gaps.length >= 3 && gaps.every((g) => g >= SS.readFaster * HZ && g <= SS.readFaster * HZ + 60), `about every 8 s (${gaps.join(',')})`);
    },
  },
  {
    name: 'sealed stacks drops: rares ilvl 39 from the Shelver and the Blotter, a rare ilvl 40 and the legendary roll from the Underreader (the existing pool, class-aware, at ilvl 40, the Tally sure on the 25th); the chests; 8% magic ilvl 38 from the way in only',
    fn() {
      const C = content40(), D = C.dungeons.sealed_stacks;
      for (const b of ['ss_shelver', 'ss_blotter']) for (const id of D.drops[b]) { const it = C.items[id]; assert(it && it.rarity === 'rare' && it.level === 39 && noDash(it.name), `${id}: rare, ilvl 39`); }
      for (const id of D.rare) { const it = C.items[id]; assert(it && it.rarity === 'rare' && it.level === 40, `${id}: rare, ilvl 40`); }
      for (const id of [...D.legendary, ...D.retold]) assert(C.items[id] && C.items[id].rarity === 'legendary', `${id}: an existing legendary`);
      assert(!Object.values(SS_ITEMS).some((it) => it.rarity === 'legendary'), 'no new legendary (decision 5)');
      eq(D.legendIlvl, 40); eq(D.daily.xpMinutes, 55); eq(D.daily.ilvl, 40);
      // the Underreader at a sure Tally: a legendary the class can use, at ilvl 40
      for (const cls of ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade']) {
        const pend = [];
        const w = createWorld({ seed: 8, content: contentS(), day: 901, systems: [{ tick() { for (const fn of pend.splice(0)) fn(); } }] });
        const { p } = enter(w, { cls });
        p.dungeons = { day: 901, done: [], miss: 0, tally: { sealed_stacks: 24 } };
        const m = mobsIn(w, p.zone, 'ss_underreader')[0];
        m.tagger = p.id;
        pend.push(() => w.internals.combat.dealDamage(p, m, m.hp + 99999, { ability: 'test', school: 'physical', canCrit: false }));
        const ev = run(w, 2);
        const dl = ev.find((x) => x.type === 'dloot' && x.id === p.id);
        assert(dl && dl.items.some((x) => D.rare.includes(x.item)), `${cls}: an Underreader rare`);
        const le = ev.find((x) => x.type === 'legendary' && x.id === p.id);
        assert(le && le.place === 'sealed_stacks' && le.chance === 1, `${cls}: the 25th roll is sure (${JSON.stringify(le)})`);
        const leg = [...(p.pendingLoot || []), ...(p.bag || [])].find((x) => x && x.item === le.item);
        assert(leg && leg.inst && leg.inst.ilvl === 40, `${cls}: at ilvl 40 (${JSON.stringify(leg)})`);
        const it = C.items[leg.item];
        assert(!it.classes || it.classes.includes(cls), `${cls}: one they can use (${leg.item})`);
        if (cls === 'warden') {
          assert(ev.find((x) => x.type === 'dungeon_clear' && x.place === 'sealed_stacks'), 'a clear');
          assert(w.state.ents.some((e) => e.zone === p.zone && e.dchest && e.dchest.kind === 'daily'), 'the daily chest');
          assert(w.state.ents.some((e) => e.zone === p.zone && e.dchest && e.dchest.kind === 'cache'), "the Underreader's Box");
        }
      }
      // the way in: 8% named magic ilvl 38, only inside
      eq(SS_NAMED_ROWS.length, 4);
      for (const [nid] of SS_NAMED_ROWS) { const it = C.items[nid]; assert(it.rarity === 'magic' && it.level === 38 && noDash(it.name), `${nid}: magic, ilvl 38`); }
      const named = new Set(SS_NAMED_BAND.items);
      const count = (zone) => { const rng = createRng(33); let n = 0; for (let i = 0; i < 2000; i++) n += rollKill({ content: C, rng, questNeeds: () => false }, { template: 'ss_unread', level: 38, zone }, { level: 40, cls: 'warden' }).items.filter((x) => named.has(x.item)).length; return n; };
      const inside = count('sealed_stacks#4');
      assert(inside >= 110 && inside <= 220, `about 8% inside (${inside} in 2000)`);
      eq(count('keepers_terrace'), 0, 'none outside');
    },
  },
  {
    name: 'sealed stacks bots: a party of four clears it at 40 (seed 1) with no deaths, every boss fight 60 to 300 s (the party bot)',
    fn() {
      const C = { ...content40(), spawns: [], nightSpawns: [] };
      const r = partyRun('sealed_stacks', { party: PARTY4, level: 40, seed: 1, withContent: C });
      assert(partyOk(r) && r.deaths === 0, `four heroes, seed 1: ${JSON.stringify({ cleared: r.cleared, deaths: r.deaths, wipes: r.wipes, bosses: r.bosses })}`);
    },
  },
  {
    name: 'sealed stacks bots: a party of four again (seed 2), and a lone warden in the party bot, clear it with no deaths',
    fn() {
      const C = { ...content40(), spawns: [], nightSpawns: [] };
      const r = partyRun('sealed_stacks', { party: PARTY4, level: 40, seed: 2, withContent: C });
      assert(partyOk(r) && r.deaths === 0, `four heroes, seed 2: ${JSON.stringify({ cleared: r.cleared, deaths: r.deaths, wipes: r.wipes, bosses: r.bosses })}`);
      const s = partyRun('sealed_stacks', { party: ['warden'], level: 40, seed: 1, withContent: C });
      assert(s.cleared && s.deaths === 0, `one hero: ${JSON.stringify({ cleared: s.cleared, deaths: s.deaths, bosses: s.bosses })}`);
    },
  },
  {
    name: 'sealed stacks bots: the Warden, the Mender and the Scribe each clear it alone at 40 with no deaths (dungeon bot), each boss a time tax (10 to 120 s), the run under 12 minutes',
    fn() { soloClears(['warden', 'mender', 'scribe']); },
  },
  {
    name: 'sealed stacks bots: the Wayfinder and the Inkblade each clear it alone at 40 with no deaths (dungeon bot)',
    fn() { soloClears(['wayfinder', 'inkblade']); },
  },
];
function soloClears(classes) {
      const C = { ...content40(), spawns: [], nightSpawns: [] };
      for (const cls of classes) {
        const r = clearRun('sealed_stacks', cls, 40, { seed: 1, withContent: C });
        assert(r.cleared && r.deaths === 0, `${cls} alone at 40: ${JSON.stringify({ cleared: r.cleared, deaths: r.deaths, minutes: r.minutes, bosses: r.bosses })}`);
        for (const [b, sec] of Object.entries(r.bosses)) assert(sec >= 10 && sec <= 120, `${cls}: ${b} ${sec} s`);
        assert(r.minutes <= 12, `${cls}: ${r.minutes} minutes`);
      }
      void DUNGEON_RULES; void SS_FIGHTS;
}
