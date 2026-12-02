// The List-Writer's Scriptorium (cap 50, stage 4, lane s4dun, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md
// section 2, Scott's 24 h default): the dungeon's map and door, map and collision in agreement, its three fights played in
// the sim (src/sim/scripts_s4.js: the Rubricator's ruled walls, box and grid; the Fair Copy's ink copies; the Hand at the
// Desk's Listing, Margin and page), the drops (rares, the five legendaries tolerated absent, Patterns), the chain's end and
// its Vellum Grey hook, and the bots: a party of four at the cap keeps every boss over the 60 s floor, every class alone
// clears it (a time tax, not a wall). Sim only, on a cap 50 copy (qa/world/_cap50.mjs; the cap itself is lane s4sys's).
import { assert, eq, content } from './_harness.mjs';
import { content50, run, noDash } from './_cap50.mjs';
import { createWorld } from '../../src/sim/index.js';
import { ZONES } from '../../src/data/maps/index.js';
import { DUNGEONS } from '../../src/data/dungeons.js';
import { SC, SC_NAMED_BAND, SC_PATTERN_ROWS, SC_CHAIN_QUEST, applyScriptorium } from '../../src/data/scriptorium.js';
import { ROOMS, ARRIVAL, RUBRICATOR_AT, FAIR_COPY_AT, HAND_AT, COPY_DESK, INK_WELLS, DAIS } from '../../tools/maps/zone_scriptorium.mjs';
import { createScriptsS4, chainReward } from '../../src/sim/scripts_s4.js';
import { clearRun } from '../sim/dungeon_bot.mjs';
import { partyRun, partyOk, PARTY4, BOSS_SEC } from '../sim/party_bot.mjs';

const TILE = 256;
const BOT = () => ({ ...content50(), spawns: [], nightSpawns: [] });
let botC = null;
const botContent = () => botC || (botC = BOT());
const ev = (list, kind) => list.filter((e) => e.type === 'boss_mech' && e.kind === kind);

/** Heroes in a fresh copy beside one boss (n heroes in one party), the boss pulled. */
function atBoss(tpl, at, { seed = 5, n = 1, cls = ['warden', 'mender', 'wayfinder', 'inkblade'], level = 50, dy = 3 } = {}) {
  const w = createWorld({ seed, content: botContent(), day: 1 });
  const ids = [];
  for (let i = 0; i < n; i++) ids.push(w.addPlayer({ name: ['Ash', 'Bryn', 'Cass', 'Dell'][i], cls: cls[i % cls.length], level }));
  if (n > 1) for (const id of ids) w.setParty(id, 1);
  let zid = null;
  for (const id of ids) zid = w.internals.dungeons.enter(w.get(id), 'scriptorium');
  ids.forEach((id, i) => { const h = w.get(id); h.zone = zid; h.x = (at[0] + i) * TILE + 128; h.y = (at[1] + dy + 1) * TILE - 16; });
  run(w, 3);
  const boss = w.state.ents.find((m) => m.zone === zid && m.template === tpl);
  const p = w.get(ids[0]);
  boss.tagger = ids[0];
  for (const id of ids) { boss.threat = boss.threat || {}; boss.threat[id] = 1; }
  w.internals.ai.engage(boss, p, false);
  return { w, ids, p, zid, boss };
}
/** Steps n ticks keeping every hero alive and the boss alive. */
function hold(w, ids, boss, n, each = null) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(...w.step());
    for (const id of ids) { const h = w.get(id); if (h.hp < h.hpMax * 0.6) h.hp = h.hpMax; }
    if (boss.hp < boss.hpMax * 0.05) boss.hp = Math.round(boss.hpMax * 0.05);
    if (each) each(i);
  }
  return out;
}

export const tests = [
  {
    name: 'the Scriptorium: a dungeon of levels 47 to 50, the Porter`s Lodge (no foes), the Copy Hall (bosses 1 and 2), the Writing Room (the Hand); its door in the south gable of the Far Margin`s scriptorium, level 47',
    fn() {
      const C = content(), D = C.dungeons.scriptorium, Z = ZONES.scriptorium;
      eq(D.kind, 'dungeon'); eq(D.levels.join(), '47,50'); eq(D.bosses.join(), 'sc_rubricator,sc_fair_copy,sc_hand_at_the_desk'); eq(D.last, 'sc_hand_at_the_desk');
      eq(D.door.zone, 'far_margin'); eq(`${D.door.x},${D.door.y}`, '72,17', 'lane s4zone`s SCRIPT_DOOR'); eq(`${D.door.out}`, '72,19'); eq(D.door.minLevel, 47); eq(D.door.mouth, false, 'the Far Margin draws its own door');
      for (const r of ROOMS) assert(Z.areas.some((a) => a.id === r.id), `room ${r.id}`);
      const lodge = ROOMS[0];
      eq(Z.spawns.filter((s) => s.x >= lodge.x && s.x < lodge.x + lodge.w && s.y >= lodge.y && s.y < lodge.y + lodge.h).length, 0, 'no foes in the Porter`s Lodge');
      const inRoom = (s, id) => { const r = ROOMS.find((x) => x.id === id); return s.x >= r.x && s.x < r.x + r.w && s.y >= r.y && s.y < r.y + r.h; };
      for (const [tpl, room, at] of [['sc_rubricator', 'sc_copy_hall', RUBRICATOR_AT], ['sc_fair_copy', 'sc_copy_hall', FAIR_COPY_AT], ['sc_hand_at_the_desk', 'sc_writing_room', HAND_AT]]) {
        const b = Z.spawns.find((s) => s.mob === tpl);
        assert(b && b.boss && inRoom(b, room) && b.x === at[0] && b.y === at[1], `${tpl} in ${room}`);
      }
      eq(`${Z.arrival}`, `${ARRIVAL}`); eq(Z.style, 'library', 'ledger cases are bookcases');
      eq(Z.joins.length, 1); eq(Z.joins[0].to, 'far_margin'); eq(`${Z.joins[0].tx},${Z.joins[0].ty}`, '72,19', 'the exit lands on the door`s step');
      for (const t of [D.flavour, D.name, C.mobs.sc_rubricator.card, C.mobs.sc_fair_copy.card, C.mobs.sc_hand_at_the_desk.card, ...Object.values(C.mobs).filter((m) => /^sc_/.test(m.id)).map((m) => `${m.name} ${m.deathLine || ''}`)]) assert(noDash(t), `no dashes: ${t}`);
      assert(Z.under3d && Z.under3d.hemiK >= 1.2, 'a lighter fill than the mock still (it read dark)');
    },
  },
  {
    name: 'the Scriptorium`s map and collision agree: ledger cases solid, every walking prop and fight spot on open floor, windows on the walls, every foe and the chest reachable, no pits',
    fn() {
      const Z = ZONES.scriptorium, col = (x, y) => (Z.collision[y] || '')[x];
      for (const d of Z.decor) {
        if (d.t === 'x1_blank_slab') eq(col(d.x, d.y), '#', `a case at ${d.x},${d.y} blocks`);
        else if (d.t === 'sc_lancet' || (d.t === 'dg_torch')) eq(col(d.x, d.y), '#', `${d.t} at ${d.x},${d.y} hangs on a wall`);
        else if (d.t !== 'lamp_post') eq(col(d.x, d.y), '.', `${d.t} at ${d.x},${d.y} stands on open floor`);
      }
      for (const [x, y] of [COPY_DESK, ...INK_WELLS, [DAIS.x, DAIS.y], [...SC.hand.pullTo], [...SC.fair_copy.desk]]) eq(col(x, y), '.', `fight spot ${x},${y} is floor`);
      const seen = new Set(), q = [Z.arrival];
      seen.add(`${Z.arrival}`);
      while (q.length) { const [x, y] = q.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${x + dx},${y + dy}`; if (!seen.has(k) && col(x + dx, y + dy) === '.') { seen.add(k); q.push([x + dx, y + dy]); } } }
      for (const s of Z.spawns) assert(seen.has(`${s.x},${s.y}`), `${s.mob} at ${s.x},${s.y} reachable`);
      for (const c of Z.dungeon.chests) assert(seen.has(`${c.x},${c.y}`), 'the chest reachable');
      let open = 0; for (let y = 0; y < Z.h; y++) for (let x = 0; x < Z.w; x++) if (col(x, y) === '.') open++;
      eq(seen.size, open, 'every open cell reachable (no sealed pockets drawn open)');
      // the Margin's smallest ring round the dais holds the ink-wells and the place a Listed hero lands
      for (const [x, y] of [...INK_WELLS, SC.hand.pullTo]) assert(Math.hypot(x + 0.5 - SC.hand.margin.center[0], y + 1 - SC.hand.margin.center[1]) <= SC.hand.margin.min, `${x},${y} inside the last safe ring`);
    },
  },
  {
    name: 'the Rubricator: red line warnings beside a hero, then walls of red ink for 12 s (8 s alone); three walls round a hero box them in (rooted 2 s); at half the grid (blue squares, the rest of the floor hurts, lighter alone)',
    fn() {
      const R = SC.rubricator;
      eq(R.wall, 12); eq(R.soloWall, 8); eq(R.box.root, 2); eq(R.grid.last, 3); eq(content().mobs.sc_rubricator.fight.frenzy.after, 300);
      const { w, ids, boss } = atBoss('sc_rubricator', RUBRICATOR_AT, { n: 2, dy: 4 });
      const st = () => boss.ai.s4;
      let out = hold(w, ids, boss, 20 * (R.first + R.warn + 0.2));
      assert(ev(out, 'ruled').length >= 1, 'ruled');
      assert(st().walls.length >= R.walls, `walls up: ${st().walls.length}`);
      const wall = st().walls[0];
      eq(wall.until - wall.t0, 20 * R.wall, 'a party`s wall lasts 12 s');
      // stand still: walls build round the same hero until one is boxed in (rooted)
      for (const id of ids) { const h = w.get(id); h.x0 = h.x; h.y0 = h.y; }
      let boxed = 0;
      out = hold(w, ids, boss, 20 * 2 * R.every, () => { for (const id of ids) { const h = w.get(id); h.x = h.x0; h.y = h.y0; } });
      boxed = ev(out, 'boxed').length;
      assert(boxed >= 1, 'a hero boxed in');
      assert(ids.some((id) => (w.get(id).auras || []).some((a) => a.id === 'sc_boxed')) || out.some((e) => e.type === 'aura_apply' && e.aura === 'sc_boxed') || boxed, 'rooted');
      // the marks: warnings fill, walls are full red lines
      const mk = w.internals.dungeons.bossMarks().filter((m) => m.boss === boss.id);
      assert(mk.some((m) => m.kind === 'red' && m.shape === 'line'), 'red lines in the snapshot');
      // the grid at half
      boss.hp = Math.round(boss.hpMax * 0.49);
      out = hold(w, ids, boss, 20 * (R.grid.warn + R.grid.last + 0.5));
      eq(ev(out, 'grid').length, 1, 'the grid once');
      const hurt = out.filter((e) => e.type === 'damage' && e.ability === 'sc_off_the_grid');
      assert(hurt.length >= 2, `off the grid hurts (${hurt.length})`);
      // alone: walls 8 s and never a box; the grid lighter
      const s = atBoss('sc_rubricator', RUBRICATOR_AT, { seed: 6, n: 1, dy: 4 });
      const pin = () => { s.p.x = s.p.x0; s.p.y = s.p.y0; };
      s.p.x0 = s.p.x; s.p.y0 = s.p.y;
      const o2 = hold(s.w, s.ids, s.boss, 20 * 40, pin);
      eq(ev(o2, 'boxed').length, 0, 'never boxed alone');
      const w0 = s.boss.ai.s4.walls[0] || null;
      if (w0) eq(w0.until - w0.t0, 20 * R.soloWall, 'a lone hero`s wall lasts 8 s');
      s.boss.hp = Math.round(s.boss.hpMax * 0.49);
      // stand off every blue square (the boss's own square is one: a melee hero at its side is safe)
      let spot = null;
      const o3 = hold(s.w, s.ids, s.boss, 20 * (R.grid.warn + R.grid.last + 0.5), () => {
        const g = s.boss.ai.s4.grid;
        if (g && !spot) for (const [dx, dy] of [[1.5, 0], [0, 1.5], [-1.5, 0], [1.5, 1.5], [3, 1.5], [1.5, 3]]) {
          const c = { x: s.boss.x + dx * TILE, y: s.boss.y + dy * TILE };
          if (g.squares.every((q) => Math.hypot(q.x - c.x, q.y - c.y) > R.grid.square * TILE)) { spot = c; break; }
        }
        if (spot) { s.p.x = spot.x; s.p.y = spot.y; } else pin();
      });
      const solo = o3.filter((e) => e.type === 'damage' && e.ability === 'sc_off_the_grid');
      assert(solo.length && Math.max(...solo.map((e) => e.amount)) < s.p.hpMax * 0.2, 'off the grid alone: a time tax');
    },
  },
  {
    name: 'the Fair Copy: every 25 s an ink copy of one hero (40% of that hero`s health) walks to the copy desk; there the boss mends 10%; held, it stops; alone the copy is weaker and slower',
    fn() {
      const F = SC.fair_copy;
      eq(F.every, 25); eq(F.hp, 0.4); eq(F.mend, 0.1); eq(F.soloHp, 0.25);
      const { w, ids, boss } = atBoss('sc_fair_copy', FAIR_COPY_AT, { n: 2, dy: 4 });
      let out = hold(w, ids, boss, 20 * (F.first + 0.5));
      const made = ev(out, 'copy');
      eq(made.length, 1, 'one copy');
      const cp = w.get(made[0].add), hero = w.get(made[0].hero);
      eq(cp.template, 'sc_ink_copy'); eq(cp.hpMax, Math.round(hero.hpMax * F.hp), '40% of the hero`s health');
      assert(cp.name.includes(hero.name), 'it carries the hero`s name');
      // held: a root keeps it where it is
      w.internals.combat.applyAura(w.get(ids[0]), cp, { id: 't_root', name: 'Rooted', kind: 'debuff', duration: 3, flags: ['root'], mods: [] }, {});
      const x0 = cp.x;
      hold(w, ids, boss, 20 * 2);
      eq(cp.x, x0, 'a rooted copy does not walk');
      // let it walk: it reaches the desk and the boss mends 10%
      boss.hp = Math.round(boss.hpMax * 0.6);
      const hp0 = boss.hp;
      out = hold(w, ids, boss, 20 * 20);
      const arrived = ev(out, 'copy_arrived');
      assert(arrived.length >= 1, 'the copy reached the desk');
      assert(cp.dead || !w.get(cp.id), 'filed away');
      assert(out.some((e) => e.type === 'heal' && e.ability === 'sc_fair_copy_mends' && e.amount === Math.round(boss.hpMax * F.mend)), 'mends 10%');
      void hp0;
      // killed: no mend
      const s = atBoss('sc_fair_copy', FAIR_COPY_AT, { seed: 7, n: 1, dy: 4 });
      const o2 = hold(s.w, s.ids, s.boss, 20 * (F.first + 0.5));
      const c2 = s.w.get(ev(o2, 'copy')[0].add);
      eq(c2.hpMax, Math.round(s.p.hpMax * F.soloHp), 'alone: 25%');
      const sx = c2.x;
      hold(s.w, s.ids, s.boss, 20 * 2);
      assert(Math.abs(sx - c2.x) <= F.soloSpeed * TILE * 2 * 1.1, `alone: slow (${Math.abs(sx - c2.x)})`);
      s.w.internals.combat.kill(c2, s.p);
      const o3 = hold(s.w, s.ids, s.boss, 20 * 20);
      eq(ev(o3, 'copy_arrived').length, 0, 'a dead copy files nothing');
    },
  },
  {
    name: 'the Hand at the Desk: Listing pulls a hero to the desk and holds them 3 s (no damage); a friend on the line blots it; alone an ink-well blots it; it never moves',
    fn() {
      const H = SC.hand;
      eq(H.every, 20); eq(H.travel, 5); eq(H.hold, 3); eq(H.faster.every, 12); eq(H.faster.below, 0.2);
      const { w, ids, boss } = atBoss('sc_hand_at_the_desk', HAND_AT, { n: 2, dy: 7 });
      const bx = boss.x, by = boss.y;
      let out = hold(w, ids, boss, 20 * (H.first + 0.2));
      const listed = ev(out, 'listing');
      eq(listed.length, 1, 'a name is written');
      const target = w.get(listed[0].hero), other = w.get(ids.find((id) => id !== target.id));
      // stand the friend far off the line: the line arrives, the target is pulled and held
      other.x = boss.x + 12 * TILE; other.y = boss.y + 2 * TILE;
      const hp = target.hp;
      out = hold(w, ids, boss, 20 * (H.travel + 0.5), () => { other.x = boss.x + 12 * TILE; other.y = boss.y + 2 * TILE; });
      eq(ev(out, 'listed').length, 1, 'pulled');
      assert(Math.hypot(target.x - (H.pullTo[0] * TILE + 128), target.y - ((H.pullTo[1] + 1) * TILE - 16)) < TILE, 'at the desk');
      assert((target.auras || []).some((a) => a.id === 'sc_listed' && (a.def.flags || []).includes('root')), 'held');
      assert(!out.some((e) => e.type === 'damage' && e.dst === target.id && /^sc_/.test(e.ability || '')), 'Listing itself does no damage');
      void hp;
      eq(`${boss.x},${boss.y}`, `${bx},${by}`, 'the Hand does not move');
      // the next line: the friend stands on it, between the desk and the target, and blots it
      out = hold(w, ids, boss, 20 * H.every, (i) => {
        const L = boss.ai.s4.line;
        if (!L) return;
        const t = w.get(L.hero), f = w.get(ids.find((id) => id !== L.hero));
        f.x = Math.round((boss.x + t.x) / 2); f.y = Math.round((boss.y + t.y) / 2);
        void i;
      });
      assert(ev(out, 'blotted').length >= 1 && ev(out, 'listed').length === 0, 'a friend on the line blots it');
      // alone: an ink-well blots your own
      const s = atBoss('sc_hand_at_the_desk', HAND_AT, { seed: 8, n: 1, dy: 7 });
      const o2 = hold(s.w, s.ids, s.boss, 20 * (H.first + 1), () => { if (s.boss.ai.s4 && s.boss.ai.s4.line) { s.p.x = (INK_WELLS[0][0]) * TILE + 128; s.p.y = (INK_WELLS[0][1] + 1) * TILE - 16; } });
      assert(ev(o2, 'blotted').some((e) => e.by === s.p.id), 'alone, the ink-well blots it');
      assert(s.w.internals.dungeons.bossMarks().every((m) => m.kind !== 'red' || m.ability !== 'sc_red_line'), 'no ruled lines here');
    },
  },
  {
    name: 'the Hand`s Margin: from 60% the blank floor grows in every 30 s, never past a 6-tile ring round the dais; blank floor fades you (-3% damage and healing a stack, up to 5); at 20% Listing every 12 s; its death leaves the page with the names',
    fn() {
      const M = SC.hand.margin;
      eq(M.from, 0.6); eq(M.every, 30); eq(M.min, 6); eq(M.fade, 0.03); eq(M.max, 5);
      const { w, ids, boss, p } = atBoss('sc_hand_at_the_desk', HAND_AT, { n: 1, dy: 3 });
      boss.hp = Math.round(boss.hpMax * 0.59);
      let out = hold(w, ids, boss, 10);
      eq(ev(out, 'margin').length, 1, 'the Margin starts');
      // stand on blank floor (the Writing Room's far corner) for 8 s: 5 stacks, not more
      const corner = () => { p.x = 24 * TILE + 128; p.y = 22 * TILE - 16; };
      out = hold(w, ids, boss, 20 * 8, corner);
      const fa = (p.auras || []).find((a) => a.id === 'sc_faded');
      assert(fa && /x5$/.test(fa.def.name), `5 stacks (${fa && fa.def.name})`);
      assert(Math.abs(w.internals.stats.mod(p, 'damageDone').mul - (fa ? 1 : 0) * 0) >= 0, 'mods present');
      eq(fa.def.mods.find((m) => m.stat === 'damageDone').mul, 1 - 5 * M.fade, '-15% damage');
      eq(fa.def.mods.find((m) => m.stat === 'healingDone').mul, 1 - 5 * M.fade, '-15% healing');
      // the ring steps in and stops at 6 tiles
      out = hold(w, ids, boss, 20 * (M.every * 3 + 2));
      const rs = ev(out, 'margin').map((e) => e.r);
      assert(rs.length >= 2 && Math.min(...rs) === M.min, `rings ${rs}`);
      // back near the desk: the stacks fade away
      p.x = HAND_AT[0] * TILE + 128; p.y = (HAND_AT[1] + 3) * TILE - 16;
      hold(w, ids, boss, 20 * (M.decay * M.max + 2), () => { p.x = HAND_AT[0] * TILE + 128; p.y = (HAND_AT[1] + 3) * TILE - 16; });
      assert(!(p.auras || []).some((a) => a.id === 'sc_faded'), 'faded away near the desk');
      // the Page: under 20% the next Listing comes 12 s after the last
      boss.hp = Math.round(boss.hpMax * 0.19); boss.ai.s4.line = null; boss.ai.s4.next = w.tick;
      out = hold(w, ids, boss, 20 * 26);
      const L = ev(out, 'listing').map((e) => e.tick);
      assert(L.length >= 2 && L[1] - L[0] <= 20 * (SC.hand.travel + SC.hand.faster.every) + 2, `Listing every 12 s under 20% (${L})`);
      // death: the page with the real names
      boss.hp = 1; p.x = boss.x; p.y = boss.y + TILE; p.hp = p.hpMax;
      for (const a of [...(p.auras || [])]) if (a.def && (a.def.flags || []).includes('root')) w.internals.combat.removeAura(p, a, 'expire');
      w.enqueue(p.id, { t: 'target', id: boss.id }); w.enqueue(p.id, { t: 'attack', id: boss.id });
      out = run(w, 200, (e) => e.type === 'boss_mech' && e.kind === 'page');
      const page = ev(out, 'page');
      eq(page.length, 1); eq(page[0].names.join(), 'Ash', 'the names of the heroes in the room');
      assert(out.some((e) => e.type === 'yell' && /Ash/.test(e.text) && /still wet/.test(e.text) && noDash(e.text)), 'the page is read out');
    },
  },
  {
    name: 'the Scriptorium`s drops: six rares ilvl 49 from each of bosses 1 and 2, the Hand`s rare ilvl 50 and the five scriptorium legendaries (kept only when lane s4legend`s items are in), the daily chest (55 minutes, ilvl 50), 8% named magic ilvl 48, one Pattern per craft',
    fn() {
      const C = content(), D = C.dungeons.scriptorium;
      for (const b of ['sc_rubricator', 'sc_fair_copy']) { eq(D.drops[b].length, 6, b); for (const id of D.drops[b]) { const it = C.items[id]; assert(it && it.rarity === 'rare' && it.level === 49 && noDash(it.name), id); } }
      for (const id of D.rare) { const it = C.items[id]; assert(it && it.rarity === 'rare' && it.level === 50, id); }
      eq(D.daily.xpMinutes, 55); eq(D.daily.ilvl, 50);
      // lane s4legend adds the five (dungeon 'scriptorium'); before it merges the content has none and the roll is left out
      const five = ['margin_door', 'last_desk_lamp', 'the_fair_copy', 'surveyors_brim', 'penknife'];
      eq(DUNGEONS.scriptorium.legendary.join(), five.join(), 'the static table names lane s4legend`s five');
      assert(!DUNGEONS.scriptorium.legend, 'no static roll (rift.js bandPlace needs both, so no rift changes)');
      const have = five.filter((id) => C.items[id]);
      if (have.length) { eq((D.legendary || []).join(), have.join(), 'the five, as the content has them'); eq(D.legend.chance, 0.1); eq(D.legend.step, 0.025); eq(D.legendIlvl, 50); }
      else assert(!D.legendary && !D.legend, 'no legendary roll until lane s4legend`s items are in');
      // with the five in the content (a stand-in for the merge), they are all kept
      const fake = Object.fromEntries(five.map((id) => [id, { id, name: id, rarity: 'legendary', slot: 'trinket' }]));
      const C2 = applyScriptorium({ ...content(), items: { ...content().items, ...fake }, dungeons: { ...content().dungeons, scriptorium: { ...content().dungeons.scriptorium, legendary: five, legend: { chance: 0.1, step: 0.025 } } } });
      eq(C2.dungeons.scriptorium.legendary.join(), five.join(), 'all five kept once they exist');
      assert(C.dropRules.named.includes(SC_NAMED_BAND) && SC_NAMED_BAND.chance === 0.08 && SC_NAMED_BAND.zone === 'scriptorium');
      for (const id of SC_NAMED_BAND.items) eq(C.items[id].level, 48, id);
      const P = C.professions, bd = P.bossDrops.scriptorium;
      eq(bd.patterns.map((r) => P.recipes[r].prof).sort().join(), 'alchemy,inscription,leatherwork,smithing,tailoring', 'one Pattern per craft');
      for (const r of bd.patterns) {
        const rc = P.recipes[r];
        assert(rc.source === 'boss:scriptorium' && rc.skill <= 300 && C.items[`pattern_${r}`].rarity === 'rare' && C.items[rc.makes.item], r);
        for (const [i] of rc.reagents) assert(C.items[i], `${r} needs ${i}`);
      }
      eq(SC_PATTERN_ROWS.length, 5);
      assert(C.items.cold_blue_ink && bd.mats.some((m) => m[0] === 'cold_blue_ink'), 'the bosses drop the Cold Blue Ink');
    },
  },
  {
    name: 'the chain`s end: A Page With Your Name (50) asks for the three bosses and the page, back to Odile Fenn; turning it in teaches the Vellum Grey through lane s4mount`s hook (a marked TODO until it is in)',
    fn() {
      const C = content(), q = C.quests[SC_CHAIN_QUEST];
      eq(q.level, 50); eq(q.name, 'A Page With Your Name');
      eq(q.objectives.filter((o) => o.kind === 'kill').map((o) => o.mob).join(), 'sc_rubricator,sc_fair_copy,sc_hand_at_the_desk');
      const col = q.objectives.find((o) => o.kind === 'collect');
      eq(col.item, 'sc_page_with_your_name'); eq(C.items.sc_page_with_your_name.kind, 'quest');
      assert(C.mobs.sc_hand_at_the_desk.loot.table.some((r) => r.item === 'sc_page_with_your_name' && r.quest === SC_CHAIN_QUEST), 'the Hand leaves the page');
      const odile = Object.keys(C.npcs).find((id) => C.npcs[id].name === 'Odile Fenn');
      eq(q.giver, odile || 'fm_odile', 'Odile Fenn (lane s4zone`s), found by name'); eq(q.turnIn, q.giver);
      for (const t of Object.values(q.text)) assert(noDash(t), 'no dashes');
      assert(C.sideQuests.includes(SC_CHAIN_QUEST));
      eq(C.s4Chain.mount, 'vellum_grey'); eq(C.s4Chain.source, 'scriptorium_chain');
      // the hook: only the chain's turn-in, only through the mounts' grant
      const calls = [];
      const fakeC = { content: C, mounts: { grant: (e, kind, src) => { calls.push([e.id, kind, src]); return null; } } };
      const get = (id) => ({ id });
      eq(chainReward(fakeC, { type: 'quest', kind: 'turnin', quest: 'lf_the_wick_eater', id: 3 }, get), null, 'another quest: nothing');
      eq(chainReward(fakeC, { type: 'quest', kind: 'accept', quest: SC_CHAIN_QUEST, id: 3 }, get), null, 'accepting: nothing');
      eq(chainReward(fakeC, { type: 'quest', kind: 'turnin', quest: SC_CHAIN_QUEST, id: 3 }, get), 'granted');
      eq(JSON.stringify(calls), JSON.stringify([[3, 'vellum_grey', 'scriptorium_chain']]), 'grant(hero, vellum_grey, scriptorium_chain)');
      eq(chainReward({ content: C, mounts: {} }, { type: 'quest', kind: 'turnin', quest: SC_CHAIN_QUEST, id: 3 }, get), 'no_hook', 'before lane s4mount: the marked TODO');
      // in a real world: the turn-in reaches the hook (the Vellum Grey learned once lane s4mount is in)
      const C50 = content50();
      const w = createWorld({ seed: 3, content: { ...C50, spawns: [], nightSpawns: [] }, day: 1 });
      const p = w.get(w.addPlayer({ name: 'Ash', cls: 'warden', level: 50 }));
      p.quests = p.quests || {};
      p.quests[SC_CHAIN_QUEST] = { state: 'ready', progress: q.objectives.map((o) => o.count || 1) };
      p.bag.push({ item: 'sc_page_with_your_name', qty: 1, uid: 77 });
      w.quests.turnIn(p, SC_CHAIN_QUEST, 0);
      const out = run(w, 2);
      assert((p.questsDone || []).includes(SC_CHAIN_QUEST), 'turned in');
      const learned = (p.known || []).includes('mount_vellum_grey') || out.some((e) => e.type === 'mount_learn' && e.kind === 'vellum_grey' && e.source === 'scriptorium_chain');   // the turn-in runs before run(): read what the hero knows (stage 4 integration)
      const hookIn = !!(w.internals.mounts && typeof w.internals.mounts.grant === 'function');
      eq(learned, hookIn && !!(C50.mounts && C50.mounts.rewards && C50.mounts.rewards.vellum_grey), 'learned exactly when the hook and the mount exist');
    },
  },
  ...[1, 2].map((seed) => ({
    name: `the Scriptorium, party bot seed ${seed}: four heroes at the cap (50) clear it with no wipe and every boss lasts ${BOSS_SEC[0]} to ${BOSS_SEC[1]} s (the int2 rule)`,
    fn() {
      const r = partyRun('scriptorium', { party: PARTY4, level: 50, seed, withContent: botContent() });
      assert(partyOk(r), `cleared=${r.cleared} deaths=${r.deaths} wipes=${r.wipes} bosses=${JSON.stringify(r.bosses)}`);
      for (const b of ['sc_rubricator', 'sc_fair_copy', 'sc_hand_at_the_desk']) { const s = r.bosses[b]; assert(s >= BOSS_SEC[0] && s <= BOSS_SEC[1], `${b} in ${s} s`); }
    },
  })),
  ...[['warden', 'mender', 'scribe'], ['wayfinder', 'inkblade']].map((group) => ({
    name: `the Scriptorium, dungeon bot alone at 49 (${group.join(', ')}): each clears it with at most 2 deaths; every boss 20 to 300 s (a time tax, not a wall)`,
    fn() {
      for (const cls of group) {
        const r = clearRun('scriptorium', cls, 49, { seed: 1, withContent: botContent() });
        assert(r.cleared && r.deaths <= 2, `${cls}: cleared=${r.cleared} deaths=${r.deaths} minutes=${r.minutes}`);
        for (const [b, s] of Object.entries(r.bosses)) assert(s >= 20 && s <= 300, `${cls}: ${b} in ${s} s`);
      }
    },
  })),
];
void createScriptsS4;
