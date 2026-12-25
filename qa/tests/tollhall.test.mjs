// The Tollhall, the Endmarket's wing 3 (stage 4, lane s4raid; brief BRIEF_cap50_far_margin.md section 3): the place and its
// two doors, the Toll-Clerk's Bar (paid squares, two to a square, the solo turn), Lot! (the called bidders, the side pen a
// friend breaks, the solo pen that opens itself), the gavel, the Book of Lots, Toll Tickets, the Toll Purse, Redeemed,
// the lockout shared with wings 1 and 2 and a lone hero's gold, and the party bot's clears (four heroes and two).
//
// Level 50 arrives with lane s4sys. Until then every hero here plays on a COPY of the content with the cap raised to 50
// (contentAt in qa/sim/party_bot.mjs); the game's numbers are never touched, and the shipped cap is used once it is 50.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/index.js';
import { resolveItem } from '../../src/sim/loot.js';
import { easternWeek } from '../../src/sim/raid.js';
import { contentAt, partyRun, partyOk } from '../sim/party_bot.mjs';
import { TOLL_ITEMS, TOLL_SETS, TOLL_RULES, TOLL_MOBS } from '../../src/data/raid_endmarket_tollhall.js';
import { FAIR_IDS } from '../../src/render3d/fair3d.js';

const DAY = 20418;            // Wednesday 2025-11-26 (any day works: the week is from the sim's day)
let C50 = null;
const content = () => C50 || (C50 = { ...contentAt(50), nightSpawns: [] });
const noDash = (t) => !/[–—]/.test(String(t));
const toTile = (e, xy) => { e.x = xy[0] * 256 + 128; e.y = (xy[1] + 1) * 256 - 16; };
const run = (w, n, pred = null) => { const out = []; for (let i = 0; i < n; i++) { const ev = w.step(1); out.push(...ev); if (pred && ev.some(pred)) break; } return out; };

function party(n, { day = DAY, cls = ['warden', 'mender', 'wayfinder', 'inkblade'], place = 'tollhall', level = 50, keep = false } = {}) {
  const w = createWorld({ seed: 7, content: { ...content(), spawns: [] }, day });
  const ps = [];
  for (let i = 0; i < n; i++) { const id = w.addPlayer({ name: `H${i}`, cls: cls[i % cls.length], level }); w.setParty(id, 5); ps.push(w.get(id)); }
  let zid = null;
  for (const p of ps) { zid = w.internals.dungeons.enter(p, place); p.zone = zid; }
  if (!keep) for (const m of w.state.ents.filter((e) => e.zone === zid && e.kind === 'mob' && !(e.spawn && e.spawn.boss))) w.internals.remove(m);
  return { w, ps, zid };
}
function killBoss(w, ps, zid, tpl) {
  const b = w.state.ents.find((e) => e.zone === zid && e.template === tpl && !e.dead);
  for (const p of ps) { p.x = b.x; p.y = b.y + 512; }
  w.internals.combat.kill(b, ps[0]);
  return w.step(2);
}
/** Start a boss's fight with every hero next to it (full health each step, so the rules are read, not the damage). */
function fight(w, ps, zid, tpl) {
  const b = w.state.ents.find((e) => e.zone === zid && e.template === tpl && !e.dead);
  for (const p of ps) { p.x = b.x; p.y = b.y + 320; p.inCombat = false; }
  w.enqueue(ps[0].id, { t: 'attack', id: b.id });
  w.step(2);
  return b;
}
const full = (ps) => { for (const p of ps) if (!p.dead) p.hp = p.hpMax; };
const bagHas = (p, id) => (p.bag || []).filter((x) => x && x.item === id).reduce((s, x) => s + x.qty, 0);

export const tests = [
  {
    name: 'tollhall data: wing 3 at level 50 for 2 to 4, its door on the Fair Gate street (needs The Streets Still Selling), the Fair Streets doors open onto it',
    fn() {
      const C = content();
      const D = C.dungeons.tollhall;
      assert(D && D.raid && D.raid.wing === 3 && D.levels.join() === '50,50' && D.bosses.join() === 'th_toll_clerk,th_lot_caller' && D.last === 'th_lot_caller', 'place');
      eq(D.raid.label, 'Raid for 2 to 4, level 50');
      assert(C.zones.tollhall && C.zones.tollhall.kind === 'dungeon' && C.zones.tollhall.dungeon.raid.wing === 3, 'zone');
      const door = (C.zones.drovers_reach.doors || []).find((d) => d.id === 'tollhall');
      assert(door && door.minLevel === 50 && door.needs === 'em_streets_still_selling' && door.x === 292 && door.y === 74, `door ${JSON.stringify(door)}`);
      // the shut Tollhall Doors in the Fair Streets: a join onto that door's middle tile, with the same gate
      // (no level on it: a hero is level-synced to 30 inside the Fair Streets; the street door checks 50 at their own level)
      const j = C.zones.endmarket_streets.joins.find((x) => x.door === 'tollhall');
      assert(j && j.to === 'drovers_reach' && j.tx === 293 && j.ty === 76 && !j.minLevel && j.needs === 'em_streets_still_selling', `streets doors ${JSON.stringify(j)}`);
      assert(C.quests.em_streets_still_selling, 'the quest the doors wait on');
      // the exit lands outside the door
      const ex = C.zones.tollhall.joins[0];
      assert(ex.to === 'drovers_reach' && ex.tx === 293 && ex.ty === 76, 'exit');
      // the mechanics' tiles are floor
      const Z = C.zones.tollhall, floor = ([x, y]) => Z.collision[y][x] === '.';
      for (const r of [...TOLL_RULES.bar.squares, ...TOLL_RULES.gavel.squares]) for (let y = r[1]; y < r[1] + r[3]; y++) for (let x = r[0]; x < r[0] + r[2]; x++) assert(floor([x, y]), `square ${r}`);
      for (const xy of [...TOLL_RULES.lot.pens, ...TOLL_RULES.lot.from, TOLL_RULES.book.lectern, TOLL_RULES.bar.pivot]) assert(floor(xy), `tile ${xy}`);
      // every Tollhall prop the maps use is one fair3d.js knows
      for (const z of [C.zones.tollhall, C.zones.endmarket_streets]) for (const d of z.decor) if (/^dg_fair_/.test(d.t)) assert(FAIR_IDS.includes(d.t), `prop ${d.t}`);
      assert(C.zones.tollhall.decor.some((d) => d.t === 'dg_fair_th_bar') && C.zones.endmarket_streets.decor.some((d) => d.t === 'dg_fair_th_doors'), 'the bar and the doors');
      // text: no em dashes anywhere a player reads it
      for (const m of Object.values(TOLL_MOBS)) assert(noDash(m.card || '') && noDash(m.deathLine || '') && noDash(m.name), m.name);
      for (const it of Object.values(TOLL_ITEMS)) assert(noDash(it.name) && noDash(it.text || ''), it.id);
      for (const s of Object.values(TOLL_SETS)) for (const b of Object.values(s.bonus)) assert(noDash(b.text), s.id);
      assert(noDash(D.door.notYet) && noDash(D.flavour), 'door text');
    },
  },
  {
    name: 'tollhall sets and tickets: a five-piece ilvl 50 set per class, five Toll Tickets, Redeemed; wings 1 and 2 untouched',
    fn() {
      const C = content();
      const sets = Object.values(C.sets).filter((s) => s.tier === 'tollhall');
      eq(sets.length, 5, 'sets');
      eq(new Set(sets.map((s) => s.cls)).size, 5, 'one per class');
      for (const s of sets) {
        assert(Object.keys(s.pieces).length === 5 && s.bonus[2] && s.bonus[4] && s.bonus[5], s.id);
        for (const [id] of Object.values(s.pieces)) assert(C.items[id] && C.items[id].level === 50 && C.items[id].set === s.id && C.items[id].rarity === 'set', id);
      }
      for (const sl of ['head', 'chest', 'legs', 'hands', 'feet']) { const t = C.items[`toll_ticket_${sl}`]; assert(t && t.use.kind === 'lot_ticket' && t.use.ticket === 'toll', sl); }
      assert(C.items.th_redeemed && C.items.th_redeemed.use.ticket === 'redeem', 'Redeemed');
      eq(Object.values(C.sets).filter((s) => s.tier === 'endmarket').length, 5, 'the Endmarket set is still five');
      assert(C.raid.places.includes('endmarket_gate') && C.raid.places.includes('endmarket_streets') && C.raid.places.includes('tollhall'), 'places');
      assert(C.raid.ticketSlots.em_turnpike && C.raid.ticketSlots.em_catchpole && C.raid.ticketSlots.th_lot_caller, 'every wing keeps its ticket slots');
      assert(C.raid.purses.endmarket_streets && C.raid.purses.tollhall && C.raid.purse, 'purses');
    },
  },
  {
    name: 'tollhall doors: shut below 50 or without The Streets Still Selling; open at 50 with it, from the Fair Gate street and through the Fair Streets doors',
    fn() {
      const C = content();
      const w = createWorld({ seed: 9, content: { ...C, spawns: [] }, day: DAY });
      const id = w.addPlayer({ name: 'Ash', cls: 'warden', level: 50, zone: 'drovers_reach', x: 293, y: 76 });
      const p = w.get(id);
      // peydoor2 (BACKLOG 238): the door is solid; walking into it never zones, the door card's Go in (delve_enter) does
      const tryDoor = () => {
        toTile(p, [293, 75]); w.enqueue(id, { t: 'move', dx: 0, dy: -1 });
        const walked = run(w, 30, (e) => e.type === 'zone'); w.enqueue(id, { t: 'move', dx: 0, dy: 0 }); w.step(1);
        eq(walked.filter((e) => e.type === 'zone').length, 0, 'walking into the door does not zone');
        w.enqueue(id, { t: 'delve_enter', door: 'tollhall' }); w.step(1); return p.zone;
      };
      eq(tryDoor(), 'drovers_reach', 'no quest: shut');
      p.questsDone = [...(p.questsDone || []), 'em_streets_still_selling'];
      w.internals.prog.setLevel(p, 40);
      eq(tryDoor(), 'drovers_reach', 'level 40: shut');
      w.internals.prog.setLevel(p, 50);
      assert(String(tryDoor()).startsWith('tollhall#'), `open: ${p.zone}`);
      // through the Fair Streets: up to the Tollhall Doors, Go out (out in front of the street door), Go in to the party's
      // copy (peydoor2: both doors are solid and ask; before, one held key walked her through both)
      const id2 = w.addPlayer({ name: 'Bryn', cls: 'mender', level: 50 });
      const q = w.get(id2);
      q.questsDone = [...(q.questsDone || []), 'em_streets_still_selling'];
      const sz = w.internals.dungeons.enter(q, 'endmarket_streets'); q.zone = sz;
      toTile(q, [40, 6]);
      w.enqueue(id2, { t: 'move', dx: 0, dy: -1 });
      const ev = run(w, 40);
      eq(ev.filter((e) => e.type === 'zone' && e.id === id2).length, 0, 'walking into the Tollhall Doors does not zone');
      w.enqueue(id2, { t: 'move', dx: 0, dy: 0 });
      w.enqueue(id2, { t: 'leave_zone' });
      ev.push(...run(w, 2));
      w.enqueue(id2, { t: 'delve_enter', door: 'tollhall' });
      ev.push(...run(w, 2));
      const hops = ev.filter((e) => e.type === 'zone' && e.id === id2).map((e) => String(e.to).split('#')[0]);
      eq(hops.join('>'), 'drovers_reach>tollhall', 'streets doors -> street door -> wing 3');
      assert(String(q.zone).startsWith('tollhall#'), q.zone);
    },
  },
  {
    name: 'tollhall lockout: Toll Tickets once a week per boss; the week is shared with wings 1 and 2; the Toll Purse with Redeemed; a lone hero gets gold only',
    fn() {
      const TT = (p) => ['head', 'hands', 'feet', 'chest', 'legs'].reduce((s, sl) => s + bagHas(p, `toll_ticket_${sl}`), 0);
      const { w, ps, zid } = party(2);
      const ws = w.internals.dungeons;
      killBoss(w, ps, zid, 'th_toll_clerk');
      for (const p of ps) { eq(TT(p), 1, `a Toll Ticket for ${p.name}`); assert(p.raid.killed.includes('th_toll_clerk'), 'locked for the week'); }
      const wk = ps[0].raid.week;
      // the Lot-Caller: a ticket and the Toll Purse (a Toll Ticket and one Redeemed)
      killBoss(w, ps, zid, 'th_lot_caller');
      for (const p of ps) { eq(TT(p), 3, 'boss ticket + Purse ticket'); eq(bagHas(p, 'th_redeemed'), 1, 'Redeemed in the purse'); assert(p.raid.purse.includes('tollhall'), 'the Toll Purse'); }
      // the same week, wing 1: its boss still loots, on the same weekly record
      for (const p of ps) { ws.leave(p); p.zone = 'world'; }
      let gz = null;
      for (const p of ps) { gz = ws.enter(p, 'endmarket_gate'); p.zone = gz; }
      killBoss(w, ps, gz, 'em_turnpike');
      for (const p of ps) assert(p.raid.week === wk && p.raid.killed.includes('em_turnpike') && p.raid.killed.includes('th_toll_clerk') && (p.bag || []).some((x) => /^lot_ticket_/.test(x.item)), 'one weekly record for every wing');
      // a fresh Tollhall copy the same week: the Clerk gives gold only, and no second Purse
      ws.destroy(zid);
      let tz = null;
      for (const p of ps) { tz = ws.enter(p, 'tollhall'); p.zone = tz; }
      killBoss(w, ps, tz, 'th_toll_clerk'); killBoss(w, ps, tz, 'th_lot_caller');
      for (const p of ps) { eq(TT(p), 3, 'locked: no new ticket'); eq(bagHas(p, 'th_redeemed'), 1, 'one Purse a week'); }
      // a new week loots again
      w.setDay(DAY + 7);
      eq(easternWeek(DAY + 7), wk + 1, 'next week');
      ws.destroy(tz);
      for (const p of ps) { tz = ws.enter(p, 'tollhall'); p.zone = tz; }
      killBoss(w, ps, tz, 'th_toll_clerk');
      for (const p of ps) { eq(TT(p), 4, 'a new week'); eq(p.raid.week, wk + 1, 'the new week'); }
      // a lone hero: gold only, no lockout used
      const solo = party(1);
      const lone = solo.ps[0], bag0 = lone.bag.length, gold0 = lone.gold || 0;
      killBoss(solo.w, solo.ps, solo.zid, 'th_lot_caller');
      assert(TT(lone) === 0 && bagHas(lone, 'th_redeemed') === 0 && !(lone.raid && lone.raid.killed.length), 'alone: no ticket, no Purse');
      assert(lone.bag.length === bag0 && (lone.gold || 0) > gold0, 'alone: gold only');
    },
  },
  {
    name: 'tollhall tickets: a Toll Ticket becomes the class piece at ilvl 50; Redeemed raises a worn Lot piece to 50 with its look (the same item)',
    fn() {
      const { w, ps } = party(1, { cls: ['warden'] });
      const p = ps[0];
      p.bag.push({ item: 'toll_ticket_chest', qty: 1, uid: 801 });
      w.enqueue(p.id, { t: 'use_item', item: 'toll_ticket_chest' }); w.step(2);
      const got = p.bag.find((x) => x && x.item === 'tollward_breastplate');
      assert(got && got.inst && got.inst.ilvl === 50 && got.inst.rarity === 'set', `piece ${JSON.stringify(got)}`);
      // Redeemed: a worn Gatebreaker's Helm (ilvl 32) becomes ilvl 50, still the same helm
      const C = w.internals.content;
      p.equip.head = { item: 'gatebreaker_helm', inst: { ilvl: 32, rarity: 'set', affixes: [], armorType: 'plate' } };
      const was = resolveItem(C, p.equip.head, 'warden');
      p.bag.push({ item: 'th_redeemed', qty: 1, uid: 802 });
      const ev = (w.enqueue(p.id, { t: 'use_item', item: 'th_redeemed' }), w.step(2));
      const r = ev.find((e) => e.type === 'raid_ticket' && e.kind === 'redeemed');
      assert(r && r.item === 'gatebreaker_helm' && r.worn, `redeemed ${JSON.stringify(r)}`);
      eq(p.equip.head.item, 'gatebreaker_helm', 'the look is kept');
      eq(p.equip.head.inst.ilvl, 50, 'ilvl 50');
      const now = resolveItem(C, p.equip.head, 'warden');
      assert(now.armor > was.armor && now.stats.sta > was.stats.sta, 'stronger at 50');
      eq(bagHas(p, 'th_redeemed'), 0, 'used up');
      // nothing left to raise: the token stays
      p.bag.push({ item: 'th_redeemed', qty: 1, uid: 803 });
      const fail = (w.enqueue(p.id, { t: 'use_item', item: 'th_redeemed' }), w.step(2));
      assert(!fail.some((e) => e.type === 'raid_ticket') && bagHas(p, 'th_redeemed') === 1, 'no piece: kept');
    },
  },
  {
    name: 'tollhall Bar: two to a gold square are paid, the rest are hit and knocked down; an interrupt does not stop it; alone it turns every 30 s and any square holds',
    fn() {
      const { w, ps, zid } = party(3);
      const b = fight(w, ps, zid, 'th_toll_clerk');
      const sq = TOLL_RULES.bar.squares[0];
      let start = null;
      for (let i = 0; i < 600 && !start; i++) { start = w.step(1).find((e) => e.type === 'raid_bar' && e.kind === 'start'); full(ps); }
      assert(start, 'a sweep');
      // three on one square: two paid, one is not
      for (const p of ps) toTile(p, [sq[0] + 1, sq[1] + 1]);
      w.internals.combat.interrupt(b, 4, ps[0]);          // a kick does not stop the bar
      assert(b.cast && b.cast.ability === 'th_bar_sweep' || w.step(1) && b.cast && b.cast.ability === 'th_bar_sweep', 'held through the interrupt');
      let swept = null;
      for (let i = 0; i < 120 && !swept; i++) { swept = w.step(1).find((e) => e.type === 'raid_bar' && e.kind === 'swept'); for (const p of ps) toTile(p, [sq[0] + 1, sq[1] + 1]); }
      assert(swept && swept.heroes === 3 && swept.paid === 2 && swept.hit === 1 && swept.next === 20, `swept ${JSON.stringify(swept)}`);
      assert(ps.filter((p) => p.auras.some((a) => a.id === 'th_knocked')).length === 1, 'one knocked down');
      // alone: any square holds, and the next sweep is 30 s off
      const s1 = party(1);
      const b1 = fight(s1.w, s1.ps, s1.zid, 'th_toll_clerk');
      let st1 = null;
      for (let i = 0; i < 600 && !st1; i++) { st1 = s1.w.step(1).find((e) => e.type === 'raid_bar' && e.kind === 'start'); full(s1.ps); }
      let sw1 = null;
      for (let i = 0; i < 120 && !sw1; i++) { toTile(s1.ps[0], [sq[0], sq[1]]); sw1 = s1.w.step(1).find((e) => e.type === 'raid_bar' && e.kind === 'swept'); full(s1.ps); }
      assert(sw1 && sw1.solo && sw1.paid === 1 && sw1.hit === 0 && sw1.next === 30, `solo ${JSON.stringify(sw1)}`);
      assert(b1.cd.th_bar_sweep - s1.w.tick >= 29 * 20, 'the solo turn is slower');
    },
  },
  {
    name: 'tollhall Lot!: three bidders walk at the called hero; one that reaches them sells them into a side pen (safe) until a friend breaks it; alone the pen opens itself',
    fn() {
      const { w, ps, zid } = party(2);
      fight(w, ps, zid, 'th_lot_caller');
      let call = null;
      for (let i = 0; i < 800 && !call; i++) { call = w.step(1).find((e) => e.type === 'raid_lot' && e.kind === 'called'); full(ps); }
      assert(call && call.walkers.length === 3, 'called');
      const h = w.get(call.hero);
      assert(h.auras.some((a) => a.id === 'th_lot_called'), 'the tag');
      for (const id of call.walkers) assert(w.get(id).template === 'th_called_bidder', 'bidders');
      // let them reach the hero (stand still)
      let pen = null;
      for (let i = 0; i < 600 && !pen; i++) { pen = w.step(1).find((e) => e.type === 'raid_lot' && e.kind === 'pen'); full(ps); }
      assert(pen && pen.hero === h.id, 'sold');
      assert(h.auras.some((a) => a.id === 'th_sold'), 'shut in');
      const near = TOLL_RULES.lot.pens.some((xy) => Math.hypot(h.x - (xy[0] * 256 + 128), h.y - ((xy[1] + 1) * 256 - 16)) < 64);
      assert(near, 'in a side pen');
      for (const id of call.walkers) assert(!w.get(id) || w.get(id).dead, 'the bidders go');
      const hpBefore = h.hp;
      const b = w.state.ents.find((e) => e.zone === zid && e.template === 'th_lot_caller');
      w.internals.combat.dealDamage(b, h, 500, { ability: 'test', school: 'physical' });
      eq(h.hp, hpBefore, 'safe in the pen');
      const hurdle = w.get(pen.hurdle);
      assert(hurdle && hurdle.template === 'em_hurdle', 'a hurdle to break');
      w.internals.combat.kill(hurdle, ps.find((p) => p.id !== h.id));
      const out = run(w, 5, (e) => e.type === 'raid_lot' && e.kind === 'broken');
      assert(out.some((e) => e.type === 'raid_lot' && e.kind === 'broken') && !h.auras.some((a) => a.id === 'th_sold'), 'a friend breaks the pen');
      // the bidders killed in time: saved
      let call2 = null;
      for (let i = 0; i < 800 && !call2; i++) { call2 = w.step(1).find((e) => e.type === 'raid_lot' && e.kind === 'called'); full(ps); }
      for (const id of call2.walkers) w.internals.combat.kill(w.get(id), ps[0]);
      assert(run(w, 5).some((e) => e.type === 'raid_lot' && e.kind === 'saved'), 'saved');
      // alone: the bidders walk slower, and the pen opens itself after 5 s; the Lot-Caller does not reset
      const s1 = party(1, { cls: ['wayfinder'] });
      const b1 = fight(s1.w, s1.ps, s1.zid, 'th_lot_caller');
      let c1 = null;
      for (let i = 0; i < 800 && !c1; i++) { c1 = s1.w.step(1).find((e) => e.type === 'raid_lot' && e.kind === 'called'); full(s1.ps); }
      assert(c1 && c1.solo, 'solo call');
      assert(s1.w.get(c1.walkers[0]).auras.some((a) => a.id === 'th_slow_bid'), 'slower bidders');
      let p1 = null;
      for (let i = 0; i < 900 && !p1; i++) { p1 = s1.w.step(1).find((e) => e.type === 'raid_lot' && e.kind === 'pen'); full(s1.ps); }
      assert(p1 && p1.solo, 'solo sold');
      const t0 = s1.w.tick;
      let open = null;
      for (let i = 0; i < 200 && !open; i++) { open = s1.w.step(1).find((e) => e.type === 'raid_lot' && (e.kind === 'opened' || e.kind === 'broken')); full(s1.ps); }
      assert(open && open.kind === 'opened' && s1.w.tick - t0 <= 5 * 20 + 2, `opened itself in 5 s (${s1.w.tick - t0} ticks)`);
      assert(!b1.dead && b1.ai.mode === 'combat' && b1.hp < b1.hpMax * 1.01, 'the Lot-Caller kept fighting');
    },
  },
  {
    name: 'tollhall gavel and the Book: on "gone" a hero off the gold is hit, one on it is not; at 35% every hero is Listed until they stand at the lectern',
    fn() {
      const { w, ps, zid } = party(2);
      const b = fight(w, ps, zid, 'th_lot_caller');
      const sq = TOLL_RULES.gavel.squares[1];
      let st = null;
      for (let i = 0; i < 900 && !st; i++) { st = w.step(1).find((e) => e.type === 'raid_gavel' && e.kind === 'start'); full(ps); for (const id of (w.state.ents.filter((e) => e.template === 'th_called_bidder' && !e.dead).map((e) => e.id))) w.internals.combat.kill(w.get(id), ps[0]); }
      assert(st, 'the count starts');
      let gone = null;
      for (let i = 0; i < 120 && !gone; i++) { toTile(ps[0], [sq[0], sq[1]]); toTile(ps[1], [30, 24]); gone = w.step(1).find((e) => e.type === 'raid_gavel' && e.kind === 'gone'); full(ps); }
      assert(gone && gone.paid === 1 && gone.hit === 1, `gone ${JSON.stringify(gone)}`);
      // the Book at 35%
      b.hp = Math.floor(b.hpMax * 0.34);
      const open = run(w, 10, (e) => e.type === 'raid_book' && e.kind === 'open').find((e) => e.type === 'raid_book' && e.kind === 'open');
      assert(open && open.heroes === 2, 'the Book opens');
      for (const p of ps) assert(p.auras.some((a) => a.id === 'th_listed'), 'Listed');
      const dmg = (p) => { const hp = p.hp; w.internals.combat.dealDamage(b, p, 100, { ability: 'test', school: 'physical' }); return hp - p.hp; };
      full(ps);
      const listedHit = dmg(ps[1]);
      toTile(ps[0], TOLL_RULES.book.lectern);
      let struck = null;
      for (let i = 0; i < 60 && !struck; i++) { toTile(ps[0], TOLL_RULES.book.lectern); struck = w.step(1).find((e) => e.type === 'raid_book' && e.kind === 'struck'); full(ps); }
      assert(struck && struck.hero === ps[0].id && !ps[0].auras.some((a) => a.id === 'th_listed'), 'struck out');
      assert(ps[1].auras.some((a) => a.id === 'th_listed'), 'the other is still Listed');
      full(ps);
      const plainHit = dmg(ps[0]);
      assert(listedHit > plainHit * 1.15, `Listed takes more (${listedHit} vs ${plainHit})`);
      // the fight ends: Listed goes with it
      w.internals.combat.kill(b, ps[0]); w.step(2);
      assert(!ps[1].auras.some((a) => a.id === 'th_listed'), 'the Book closes');
    },
  },
  {
    name: 'party bot: four heroes at 50 clear the Tollhall (no wipe, deaths <= 2, each boss 60 to 300 s)',
    fn() {
      const r = partyRun('tollhall', { level: 50, seed: 1 });
      assert(partyOk(r), `four: ${JSON.stringify(r)}`);
      assert(r.bar && r.bar.sweeps >= 2 && r.gavel && r.gavel.counts >= 1 && r.lot && r.lot.called >= 2 && r.book && r.book.struck >= 1, `the mechanics ran: ${JSON.stringify(r)}`);
    },
  },
  {
    name: 'party bot: two heroes at 50 clear the Tollhall too',
    fn() {
      const r = partyRun('tollhall', { level: 50, seed: 2, party: ['warden', 'mender'] });
      assert(r.cleared && r.wipes === 0, `two: ${JSON.stringify(r)}`);
    },
  },
];
