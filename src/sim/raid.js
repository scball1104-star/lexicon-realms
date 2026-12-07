// The raid's rules (wave 10 draid, 2026-11-25; Scott: "Go with your recommendations"; wing 2 2026-11-26; wing 3, the
// Tollhall, stage 4 lane s4raid 2026-12-01; the data is src/data/raid_endmarket.js, src/data/raid_endmarket_streets.js,
// src/data/raid_endmarket_tollhall.js and src/data/raid_places.js, content.raid). Pure: no clock, no Math.random (the
// world rng).
//
//   const RD = createRaid(D)   D = { state, content, emit, rng, get, add, remove, spawnMob, bagAdd, onBag, combat, ai }
//   RD.isRaid(zid)             is this zone a raid place (or a copy of one)
//   RD.onKill(mob, p, drop)    per hero who shares the kill: the lockout, a Lot, Street or Toll Ticket, the Purse
//   RD.useTicket(e, def, u)    a Lot, Street or Toll Ticket turned into gear, or a Redeemed token used -> null, or the
//                              reason it failed
//   RD.tick()                  once per world step: the bosses' party rules (toll, pen, Weigh the Lot, Sold!, Hook; wing 3:
//                              the Bar, Lot!, the gavel, the Book of Lots)
//   RD.weekOf(day)             the Eastern Monday week of a sim day
//
// The lockout. Loot once per hero, per boss, per Eastern calendar week: the week is worked out from the sim's day
// (world.setDay, the same day the bounty boards use), so no new clock enters the sim. A hero who killed a boss this week
// still gets its gold, never its loot. Boss kills are not kept between sittings: a copy resets as every dungeon copy does.
// A lone hero (fewer than RAID_RULES.minParty heroes inside the copy) gets gold only. Saved per hero as
// `p.raid = { week, killed: [bossIds], purse: [placeIds] }` (saveFields; additive, SAVE_VERSION unchanged).
//
// Teamwork rules cost a lone hero time, never damage they cannot avoid: alone in the toll ring you are held in place
// (the toll is paid in time), and a penned hero alone breaks their own hurdle with no flock trampling them.
import { zoneBase } from './dungeons.js';

const TICK_HZ = 20;
const T = (sec) => Math.round((sec || 0) * TICK_HZ);
const SUB = 16;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz', VOWELS = 'aeiou';

/** The Monday week of an Eastern day number. The same rule as src/sim/eastern_week.js easternWeek (wave 10 dflow); the
 *  lead joins the two at merge (this file then imports it). Day 0 (1970-01-01) was a Thursday, day -3 a Monday. */
export function easternWeek(day) { return Math.floor(((day | 0) + 3) / 7); }

export function createRaid(D) {
  const { state, content, emit, rng } = D;
  const RR = content.raid;
  if (!RR) return null;
  const PL = content.dungeons || {};
  const zones = content.zones;
  const now = () => state.tick;
  const K = () => D.combat();
  const items = () => content.items || {};
  const placeOf = (zid) => { const p = PL[zoneBase(zid)]; return p && p.raid ? p : null; };
  const isRaid = (zid) => !!placeOf(zid);
  const weekOf = (day = state.day) => easternWeek(day);
  const heroesIn = (zid, alive = false) => state.ents.filter((e) => e.kind === 'player' && e.zone === zid && (!alive || !e.dead));
  const distPx = (a, x, y) => Math.hypot(a.x - x, a.y - y) / SUB;

  function raidOf(p) {
    const w = weekOf();
    if (!p.raid || typeof p.raid !== 'object' || p.raid.week !== w) p.raid = { week: w, killed: [], purse: [] };
    p.raid.killed = p.raid.killed || []; p.raid.purse = p.raid.purse || [];
    return p.raid;
  }
  const setFor = (cls, tier = 'endmarket') => Object.values(content.sets || {}).find((s) => s.tier === tier && s.cls === cls) || null;
  function owns(p, id) {
    if (Object.values(p.equip || {}).some((x) => x && (typeof x === 'string' ? x : x.item) === id)) return true;
    return (p.bag || []).some((x) => x && x.item === id);
  }
  const ticketId = (slot) => String(slot).startsWith('street_') ? `street_ticket_${slot.slice(7)}` : String(slot).startsWith('toll_') ? `toll_ticket_${slot.slice(5)}` : `lot_ticket_${slot}`;
  const holdsTicket = (p, slot) => (p.bag || []).some((x) => x && x.item === ticketId(slot));
  function streetIds(cls, kind) {
    const G = RR.streetGear || {};
    if (kind === 'trinket' || (kind === 'off' && cls === 'wayfinder')) return [...(G.trinket || [])];
    const one = G[kind] && G[kind][cls];
    return one ? [one] : [];
  }
  function ownsSlot(p, slot) {
    if (String(slot).startsWith('street_')) return streetIds(p.cls, slot.slice(7)).some((id) => owns(p, id)) || holdsTicket(p, slot);
    if (String(slot).startsWith('toll_')) { const ts = setFor(p.cls, 'tollhall'), k = slot.slice(5); return !!(ts && ts.pieces[k] && owns(p, ts.pieces[k][0])) || holdsTicket(p, slot); }
    const set = setFor(p.cls);
    return !!(set && set.pieces[slot] && owns(p, set.pieces[slot][0])) || holdsTicket(p, slot);
  }
  function slotFor(p, slots) {
    const lacking = slots.filter((s) => !ownsSlot(p, s));
    const pool = lacking.length ? lacking : slots;
    return pool[rng.int(0, pool.length - 1)];
  }
  const tilePx = (xy) => ({ x: xy[0] * 256 + 128, y: (xy[1] + 1) * 256 - 16 });
  const keepOnlyQuest = (drop) => { drop.items = drop.items.filter((it) => { const d = items()[it.item]; return d && d.kind === 'quest'; }); };

  function onKill(mob, p, drop) {
    const place = placeOf(mob.zone);
    if (!place || !p || p.kind !== 'player' || !(place.bosses || []).includes(mob.template)) return;
    const tpl = mob.template;
    const n = heroesIn(mob.zone).length;
    const r = raidOf(p);
    if (n < (RR.minParty || 2)) { keepOnlyQuest(drop); emit({ type: 'raid_loot', id: p.id, place: place.id, boss: tpl, kind: 'alone', heroes: n }); return; }
    if (r.killed.includes(tpl)) { keepOnlyQuest(drop); emit({ type: 'raid_loot', id: p.id, place: place.id, boss: tpl, kind: 'locked', week: r.week }); return; }
    r.killed.push(tpl);
    const slot = slotFor(p, (RR.ticketSlots || {})[tpl] || ['head', 'chest', 'legs', 'hands', 'feet']);
    drop.items.push({ item: ticketId(slot), qty: 1 });
    emit({ type: 'raid_loot', id: p.id, place: place.id, boss: tpl, kind: 'ticket', slot, week: r.week });
    if (tpl !== place.last || r.purse.includes(place.id)) return;
    // the Fair Purse or the Street Purse: the first kill of the wing's last boss this week (per place, so both can drop)
    r.purse.push(place.id);
    const pu = (RR.purses && RR.purses[place.id]) || RR.purse || { gold: [100, 150], glyphs: 3, tickets: 1 };
    const gold = rng.int(pu.gold[0], Math.max(pu.gold[0], pu.gold[1]));
    drop.gold = (drop.gold || 0) + gold;
    const glyphs = [];
    for (let i = 0; i < (pu.glyphs || 0); i++) {
      const pool = rng.chance(0.2) ? VOWELS : LETTERS.split('').filter((L) => !VOWELS.includes(L)).join('');
      const id = `glyph_${pool[rng.int(0, pool.length - 1)]}`;
      if (items()[id]) { drop.items.push({ item: id, qty: 1 }); glyphs.push(id); }
    }
    const tickets = [];
    const purseSlots = place.id === 'endmarket_streets'
      ? ['head', 'chest', 'legs', 'hands', 'feet', 'street_weapon', 'street_off', 'street_trinket']
      : place.id === 'tollhall' ? ['toll_head', 'toll_chest', 'toll_legs', 'toll_hands', 'toll_feet']      // s4raid: the Toll Purse
        : ['head', 'chest', 'legs', 'hands', 'feet'];
    for (let i = 0; i < (pu.tickets || 0); i++) { const s = slotFor(p, purseSlots); drop.items.push({ item: ticketId(s), qty: 1 }); tickets.push(s); }
    if (pu.redeemed && items().th_redeemed) drop.items.push({ item: 'th_redeemed', qty: pu.redeemed });   // s4raid: Redeemed
    emit({ type: 'raid_purse', id: p.id, place: place.id, gold, glyphs, tickets, week: r.week, ...(pu.redeemed ? { redeemed: pu.redeemed } : {}) });
  }

  /** A Street Ticket: the class weapon, off-hand or a trinket they lack (a Wayfinder's off ticket is a trinket). */
  function useStreetTicket(e, def, u) {
    const kind = u.slot;
    let ids = streetIds(e.cls, kind);
    if (!ids.length) return 'no_item';
    let id = ids.find((i) => !owns(e, i)) || ids[0];
    if (owns(e, id)) {
      const G = RR.streetGear || {};
      const all = [...new Set([...Object.values(G.weapon || {}), ...Object.values(G.off || {}), ...(G.trinket || [])])];
      const lack = all.find((i) => items()[i] && (!items()[i].classes || items()[i].classes.includes(e.cls)) && !owns(e, i));
      if (lack) id = lack;
    }
    const it = items()[id];
    if (!it) return 'no_item';
    const inst = { ilvl: it.level, rarity: it.rarity || 'epic', affixes: [], armorType: it.armorType || null, weaponType: it.weaponType || null };
    if (D.bagAdd(e, id, 1, inst, content) < 1) return 'bag_full';
    emit({ type: 'raid_ticket', id: e.id, ticket: def.id, item: id, slot: kind, kind: 'street' });
    emit({ type: 'loot', id: e.id, from: e.id, gold: 0, items: [{ item: id, qty: 1, inst }] });
    return null;
  }
  /** s4raid: Redeemed. The first Lot or Street piece the hero holds below the Tollhall's ilvl (worn first, then the bags)
   *  becomes that ilvl, its look kept (the same item: resolveItem scales a set piece's stats, armor and weapon damage by
   *  inst.ilvl). A short "Redeemed" buff makes the sheet count it at once. */
  function useRedeemed(e, def) {
    const to = RR.tollIlvl || 50;
    const G = RR.streetGear || {};
    const street = new Set([...Object.values(G.weapon || {}), ...Object.values(G.off || {}), ...(G.trinket || [])]);
    const old = (id) => { const d = items()[id]; return !!(d && ((d.set && (content.sets || {})[d.set] && content.sets[d.set].tier === 'endmarket') || street.has(id))); };
    const lvl = (x) => (x && x.inst && x.inst.ilvl) || ((items()[x && x.item] || {}).level || 0);
    let where = null;
    for (const slot of ['head', 'chest', 'legs', 'hands', 'feet', 'main', 'two', 'off', 'trinket', 'trinket2']) {
      const x = (e.equip || {})[slot];
      if (!x) continue;
      const entry = typeof x === 'string' ? { item: x } : x;
      if (old(entry.item) && lvl(entry) < to) { where = { equip: slot, entry }; break; }
    }
    if (!where) { const i = (e.bag || []).findIndex((x) => x && old(x.item) && lvl(x) < to); if (i >= 0) where = { bag: i, entry: e.bag[i] }; }
    if (!where) return 'no_item';
    const d = items()[where.entry.item];
    const inst = { ...(where.entry.inst || { rarity: d.rarity, affixes: [], armorType: d.armorType || null, weaponType: d.weaponType || null }), ilvl: to, redeemed: true };
    if (where.equip) e.equip[where.equip] = { ...where.entry, inst };
    else e.bag[where.bag] = { ...where.entry, inst };
    K().applyAura(e, e, { id: 'th_redeemed', name: 'Redeemed', icon: 'icon_scroll', kind: 'buff', duration: 3 }, {});
    emit({ type: 'raid_ticket', id: e.id, ticket: def.id, item: where.entry.item, kind: 'redeemed', ilvl: to, worn: !!where.equip });
    return null;
  }
  /** A Lot Ticket (or a Toll Ticket): the hero's class piece for its slot (a slot they already own a piece of becomes one they lack). */
  function useTicket(e, def, u) {
    if ((u && u.ticket === 'street') || String(def.id || '').startsWith('street_ticket_')) return useStreetTicket(e, def, u);
    if (u && u.ticket === 'redeem') return useRedeemed(e, def);      // s4raid
    const set = setFor(e.cls, u && u.ticket === 'toll' ? 'tollhall' : 'endmarket');
    if (!set) return 'no_set';
    let slot = u.slot;
    if (owns(e, set.pieces[slot][0])) { const lack = Object.keys(set.pieces).find((s) => !owns(e, set.pieces[s][0])); if (lack) slot = lack; }
    const id = set.pieces[slot][0];
    const cg = (content.classGear || {})[e.cls];
    const inst = { ilvl: items()[id].level, rarity: 'set', affixes: [], armorType: cg ? cg.armor : set.armor };
    if (D.bagAdd(e, id, 1, inst, content) < 1) return 'bag_full';
    emit({ type: 'raid_ticket', id: e.id, ticket: def.id, item: id, slot, ...(u && u.ticket === 'toll' ? { kind: 'toll' } : {}) });
    emit({ type: 'loot', id: e.id, from: e.id, gold: 0, items: [{ item: id, qty: 1, inst }] });
    return null;
  }

  // ---------------------------------------------------------------- the bosses' party rules
  function freeNear(zid, tx, ty) {
    const z = zones[zid];
    const ok = (x, y) => z.collision[y] && z.collision[y][x] === '.';
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) if (ok(tx + dx, ty + dy)) return [tx + dx, ty + dy];
    return [tx, ty];
  }
  function toll(m, b) {
    const R = RR.toll;
    if (m.cast && m.cast.ability === 'em_pay_toll' && !b.toll && m.cast.at) b.toll = { x: m.cast.at.x, y: m.cast.at.y, end: m.cast.endTick };
    if (!b.toll || now() < b.toll.end) return;
    const { x, y } = b.toll;
    b.toll = null;
    const heroes = heroesIn(m.zone, true);
    if (!heroes.length) return;
    const inside = heroes.filter((h) => distPx(h, x, y) <= R.radiusPx);
    const portion = (h) => K().rawAmount(m, h, { mobHit: R.swings }, {});
    if (heroes.length === 1) {
      const h = heroes[0];
      if (inside.length) K().applyAura(m, h, { id: 'em_toll_paid', name: 'Toll Paid', icon: 'stun', kind: 'debuff', duration: R.soloRootSec, flags: ['root'] }, {});
      else K().dealDamage(m, h, portion(h), { ability: 'em_pay_toll', school: 'physical' });
    } else if (inside.length) {
      const total = heroes.reduce((s, h) => s + portion(h), 0);
      for (const h of inside) K().dealDamage(m, h, total / inside.length, { ability: 'em_pay_toll', school: 'physical' });
    } else {
      for (const h of heroes) K().dealDamage(m, h, portion(h) * (1 + R.unpaidMult), { ability: 'em_pay_toll', school: 'physical' });
    }
    emit({ type: 'raid_toll', id: m.id, zone: m.zone, heroes: heroes.length, inside: inside.length });
  }
  function herd(m, b) {
    const R = RR.herd;
    if (b.pen) {
      const h = D.get(b.pen.hero), u = D.get(b.pen.hurdle);
      const free = !u || u.dead || !h || h.dead || h.zone !== m.zone;
      if (free || now() >= b.pen.until) {
        if (h) for (const a of [...(h.auras || [])]) if (a.id === 'em_penned') K().removeAura(h, a, 'cancel');
        if (u && !u.dead) { D.remove(u); emit({ type: 'despawn', id: u.id, template: u.template, zone: u.zone, kind: 'mob' }); }
        emit({ type: 'raid_pen', id: m.id, zone: m.zone, kind: free ? 'broken' : 'out', hero: b.pen.hero });
        b.pen = null;
      } else if ((now() - b.pen.at) % TICK_HZ === 0 && now() > b.pen.at && heroesIn(m.zone, true).length > 1) {
        K().dealDamage(m, h, K().rawAmount(m, h, { mobHit: R.flockSwings }, {}), { ability: 'em_flock', school: 'physical' });
      }
      return;
    }
    if (now() < b.nextHerd) return;
    b.nextHerd = now() + T(R.every);
    const heroes = heroesIn(m.zone, true).filter((h) => distPx(h, m.x, m.y) <= 30 * 16);
    if (!heroes.length) return;
    const pool = heroes.length > 1 ? heroes.filter((h) => h.id !== m.ai.target) : heroes;
    const h = pool.slice().sort((a, c) => distPx(c, m.x, m.y) - distPx(a, m.x, m.y) || a.id - c.id)[0];
    K().applyAura(m, h, { id: 'em_penned', name: 'Penned', icon: 'stun', kind: 'debuff', duration: R.pennedSec, flags: ['root'] }, {});
    const [tx, ty] = freeNear(m.zone, Math.floor(h.x / 256), Math.floor((h.y - 1) / 256));
    const u = D.spawnMob({ zone: m.zone, mob: 'em_hurdle', level: m.level, x: tx, y: ty, wander: 0, temporary: true });
    u.raidPen = h.id;
    b.pen = { hero: h.id, hurdle: u.id, at: now(), until: now() + T(R.pennedSec) };
    emit({ type: 'yell', id: m.id, text: 'Come by! Come by!' });
    emit({ type: 'raid_pen', id: m.id, zone: m.zone, kind: 'penned', hero: h.id, hurdle: u.id });
  }

  function knockFrom(h, fromX, fromY, tiles) {
    const z = zones[h.zone];
    if (!z) return;
    const dx = h.x - fromX, dy = h.y - fromY, len = Math.hypot(dx, dy) || 1;
    const nx = h.x + (dx / len) * tiles * 256, ny = h.y + (dy / len) * tiles * 256;
    const tx = Math.floor(nx / 256), ty = Math.floor((ny - 1) / 256);
    if (z.collision[ty] && z.collision[ty][tx] === '.') { h.x = nx; h.y = ny; }
  }
  function pullToward(h, m, sub) {
    const z = zones[h.zone];
    if (!z) return;
    const dx = m.x - h.x, dy = m.y - h.y, len = Math.hypot(dx, dy) || 1;
    const nx = h.x + (dx / len) * sub, ny = h.y + (dy / len) * sub;
    const tx = Math.floor(nx / 256), ty = Math.floor((ny - 1) / 256);
    if (z.collision[ty] && z.collision[ty][tx] === '.') { h.x = nx; h.y = ny; }
  }
  function weigh(m, b) {
    const R = RR.weigh;
    if (!R) return;
    if (m.cast && m.cast.ability === 'em_weigh_lot') {
      if (!b.weigh) {
        const heroes = heroesIn(m.zone, true);
        const heavy = heroes.find((h) => h.id === m.ai.target) || heroes[0];
        if (heavy) K().applyAura(m, heavy, { id: 'em_heavy', name: 'Heavy', icon: 'stun', kind: 'debuff', duration: (R.castSec || 3) + 0.5 }, {});
        b.weigh = { end: m.cast.endTick, heavy: heavy ? heavy.id : null };
        emit({ type: 'raid_weigh', id: m.id, zone: m.zone, kind: 'start', heavy: heavy ? heavy.id : null });
      }
      return;
    }
    if (!b.weigh || now() < b.weigh.end) return;
    const gold = tilePx(R.gold), blue = tilePx(R.blue);
    const on = (h, p) => distPx(h, p.x, p.y) <= R.radiusPx;
    const heroes = heroesIn(m.zone, true);
    const heavy = D.get(b.weigh.heavy);
    b.weigh = null;
    if (!heroes.length) return;
    const goldPaid = !!(heavy && !heavy.dead && heavy.zone === m.zone && on(heavy, gold));
    const bluePaid = heroes.some((h) => (!heavy || h.id !== heavy.id) && on(h, blue));
    const mid = tilePx([Math.round((R.gold[0] + R.blue[0]) / 2), Math.round((R.gold[1] + R.blue[1]) / 2)]);
    if (heroes.length === 1) {
      const h = heroes[0];
      if (goldPaid || on(h, gold)) K().applyAura(m, h, { id: 'em_weigh_paid', name: 'Weighed', icon: 'stun', kind: 'debuff', duration: R.soloRootSec, flags: ['root'] }, {});
      else { K().dealDamage(m, h, K().rawAmount(m, h, { mobHit: R.paidSwings }, {}) * (1 + R.unpaidMult), { ability: 'em_weigh_lot', school: 'physical' }); knockFrom(h, mid.x, mid.y, 1.5); }
      emit({ type: 'raid_weigh', id: m.id, zone: m.zone, kind: goldPaid || on(h, gold) ? 'solo' : 'unpaid', heroes: 1, gold: goldPaid || on(h, gold), blue: false });
      return;
    }
    if (goldPaid && bluePaid) {
      const inside = heroes.filter((h) => on(h, gold) || on(h, blue));
      const total = heroes.reduce((s, h) => s + K().rawAmount(m, h, { mobHit: R.paidSwings }, {}), 0);
      for (const h of inside) K().dealDamage(m, h, total / inside.length, { ability: 'em_weigh_lot', school: 'physical' });
      emit({ type: 'raid_weigh', id: m.id, zone: m.zone, kind: 'paid', heroes: heroes.length, gold: true, blue: true, inside: inside.length });
    } else {
      for (const h of heroes) {
        if (on(h, gold) || on(h, blue)) continue;
        K().dealDamage(m, h, K().rawAmount(m, h, { mobHit: R.paidSwings }, {}) * (1 + R.unpaidMult), { ability: 'em_weigh_lot', school: 'physical' });
        knockFrom(h, mid.x, mid.y, 1.5);
      }
      emit({ type: 'raid_weigh', id: m.id, zone: m.zone, kind: 'unpaid', heroes: heroes.length, gold: goldPaid, blue: bluePaid });
    }
  }
  function onStall(h, color, R) {
    const p = tilePx(R.stalls[color]);
    return distPx(h, p.x, p.y) <= (R.radiusPx || 40);
  }
  function startSold(m, b, R, opts) {
    const heroes = heroesIn(m.zone, true);
    if (!heroes.length) return;
    const pool = heroes.length > 1 ? heroes.filter((h) => h.id !== m.ai.target) : heroes;
    const h = (opts.hero && D.get(opts.hero) && !D.get(opts.hero).dead) ? D.get(opts.hero) : pool.slice().sort((a, c) => a.id - c.id)[0];
    if (!h) return;
    let color = opts.color;
    if (!color) {
      if (heroes.length === 1) color = R.colors.slice().sort((a, c) => distPx(h, tilePx(R.stalls[a]).x, tilePx(R.stalls[a]).y) - distPx(h, tilePx(R.stalls[c]).x, tilePx(R.stalls[c]).y))[0];
      else color = R.colors[rng.int(0, R.colors.length - 1)];
    }
    const win = heroes.length === 1 ? R.soloWindowSec : (opts.jump ? R.jumpSec : R.windowSec);
    // soldtag: every end of the tag (dispel, death, expiry out of the zone, paid, fail) takes the stall colour off the hero
    K().applyAura(m, h, { id: 'em_sold_tag', name: 'Sold!', icon: 'icon_scroll', kind: 'debuff', duration: win, dispel: 'magic',
      onEnd: [{ type: 'script', name: 'em_sold_clear', to: 'holder' }] }, {});
    h.soldColor = color;
    b.sold = { hero: h.id, color, until: now() + T(win), jumped: !!opts.jump || !!(opts.jumped) };
    emit({ type: 'yell', id: m.id, text: `Sold! ${color}!` });
    emit({ type: 'raid_sold', id: m.id, zone: m.zone, kind: opts.jump ? 'jump' : 'tag', hero: h.id, color });
  }
  function sold(m, b) {
    const R = RR.sold;
    if (!R) return;
    if (b.sold) {
      const h = D.get(b.sold.hero);
      const has = !!(h && !h.dead && h.zone === m.zone && (h.auras || []).some((a) => a.id === 'em_sold_tag'));
      if (!has) { emit({ type: 'raid_sold', id: m.id, zone: m.zone, kind: 'cleared', hero: b.sold.hero, color: b.sold.color }); b.sold = null; return; }
      if (onStall(h, b.sold.color, R)) {
        for (const a of [...(h.auras || [])]) if (a.id === 'em_sold_tag') K().removeAura(h, a, 'cancel');
        delete h.soldColor;
        emit({ type: 'raid_sold', id: m.id, zone: m.zone, kind: 'paid', hero: h.id, color: b.sold.color });
        b.sold = null;
        return;
      }
      if (now() < b.sold.until) return;
      const friends = heroesIn(m.zone, true).filter((x) => x.id !== h.id && onStall(x, b.sold.color, R));
      const portion = K().rawAmount(m, h, { mobHit: R.burstSwings }, {});
      const split = friends.length ? [h, ...friends] : [h];
      for (const t of split) K().dealDamage(m, t, portion / split.length, { ability: 'em_sold', school: 'shadow' });
      for (const a of [...(h.auras || [])]) if (a.id === 'em_sold_tag') K().removeAura(h, a, 'expire');
      const color = b.sold.color, jumped = b.sold.jumped, hero = h.id;
      delete h.soldColor;
      b.sold = null;
      emit({ type: 'raid_sold', id: m.id, zone: m.zone, kind: 'fail', hero, color, split: split.length });
      if (heroesIn(m.zone, true).length > 1 && !jumped) {
        const next = R.colors.find((c) => c !== color) || R.colors[0];
        startSold(m, b, R, { hero, color: next, jump: true, jumped: true });
      }
      return;
    }
    if (now() < b.nextSold) return;
    b.nextSold = now() + T(R.every);
    startSold(m, b, R, {});
  }
  function hookClear(m, b, kind) {
    const h = b.hook && D.get(b.hook.hero), u = b.hook && D.get(b.hook.ring);
    if (h) for (const a of [...(h.auras || [])]) if (a.id === 'em_hooked' || a.id === 'em_hook_root') K().removeAura(h, a, 'cancel');
    if (u && !u.dead) { D.remove(u); emit({ type: 'despawn', id: u.id, template: u.template, zone: u.zone, kind: 'mob' }); }
    emit({ type: 'raid_hook', id: m.id, zone: m.zone, kind, hero: b.hook && b.hook.hero, ring: b.hook && b.hook.ring });
    b.hook = null;
  }
  function hook(m, b) {
    const R = RR.hook;
    if (!R) return;
    if (b.hook) {
      const h = D.get(b.hook.hero), u = D.get(b.hook.ring);
      const broken = !u || u.dead;
      const gone = !h || h.dead || h.zone !== m.zone;
      if (broken || gone) { hookClear(m, b, broken && !gone ? 'broken' : 'out'); return; }
      if (now() >= b.hook.until) {
        K().dealDamage(m, h, K().rawAmount(m, h, { mobHit: R.failSwings }, {}), { ability: 'em_hook_draw', school: 'physical' });
        K().applyAura(m, h, { id: 'em_hook_stun', name: 'Hooked', icon: 'stun', kind: 'debuff', duration: R.stunSec, flags: ['stun'] }, {});
        pullToward(h, m, 2 * 256);
        hookClear(m, b, 'fail');
        return;
      }
      if (heroesIn(m.zone, true).length > 1) pullToward(h, m, (R.pullSpeed || 28) * 16 / TICK_HZ);
      return;
    }
    if (now() < b.nextHook) return;
    b.nextHook = now() + T(R.every);
    const heroes = heroesIn(m.zone, true).filter((h) => distPx(h, m.x, m.y) <= 30 * 16);
    if (!heroes.length) return;
    const pool = heroes.length > 1 ? heroes.filter((h) => h.id !== m.ai.target) : heroes;
    const h = pool.slice().sort((a, c) => distPx(c, m.x, m.y) - distPx(a, m.x, m.y) || a.id - c.id)[0];
    const solo = heroes.length === 1;
    if (solo) K().applyAura(m, h, { id: 'em_hook_root', name: 'Hooked', icon: 'stun', kind: 'debuff', duration: R.soloRootSec, flags: ['root'] }, {});
    else K().applyAura(m, h, { id: 'em_hooked', name: 'Hook and Draw', icon: 'icon_slow', kind: 'debuff', duration: R.windowSec, flags: ['slow'], mods: [{ stat: 'speed', add: -0.4 }] }, {});
    const [hx, hy] = [Math.floor(h.x / 256), Math.floor((h.y - 1) / 256)];
    const [bx, by] = [Math.floor(m.x / 256), Math.floor((m.y - 1) / 256)];
    const [tx, ty] = freeNear(m.zone, solo ? hx : bx, solo ? hy : by);
    const u = D.spawnMob({ zone: m.zone, mob: 'em_chain_ring', level: m.level, x: tx, y: ty, wander: 0, temporary: true });
    b.hook = { hero: h.id, ring: u.id, at: now(), until: now() + T(R.windowSec) };
    emit({ type: 'yell', id: m.id, text: 'The hook finds you!' });
    emit({ type: 'raid_hook', id: m.id, zone: m.zone, kind: 'hooked', hero: h.id, ring: u.id });
  }

  // ---------------------------------------------------------------- wing 3, the Tollhall (s4raid)
  const tileOf = (h) => [Math.floor(h.x / 256), Math.floor((h.y - 1) / 256)];
  const inRect = (h, r) => { const [tx, ty] = tileOf(h); return tx >= r[0] && ty >= r[1] && tx < r[0] + r[2] && ty < r[1] + r[3]; };
  const hasAura = (h, id) => (h.auras || []).some((a) => a.id === id);
  const dropAura = (h, id, why = 'cancel') => { if (h) for (const a of [...(h.auras || [])]) if (a.id === id) K().removeAura(h, a, why); };
  /** Who stands paid: each square lifts the bar (or holds off the gavel) for `per` heroes, the nearest its middle first. */
  function paidHeroes(heroes, squares, per, solo) {
    const paid = new Set();
    for (const r of squares) {
      const on = heroes.filter((h) => inRect(h, r));
      const cx = (r[0] + r[2] / 2) * 256, cy = (r[1] + r[3] / 2) * 256;
      on.sort((a, c) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(c.x - cx, c.y - cy) || a.id - c.id);
      for (const h of on.slice(0, solo ? on.length : per)) paid.add(h.id);
    }
    return paid;
  }
  /** The Bar and the gavel cannot be stopped (the brief's mechanics are the room's, not a spell): a cast an interrupt or
   *  a stun broke is put back with the time it had left, so the telegraph a hero sees is the one that comes down. */
  function holdCast(m, rec, ability) {
    if (m.cast && m.cast.ability === ability) { rec.end = m.cast.endTick; return; }
    if (now() >= rec.end || m.dead) return;
    m.cast = { ...rec.cast, endTick: rec.end };
    emit({ type: 'cast_start', src: m.id, ability, target: rec.cast.target, castTicks: rec.end - now(), held: true });
  }
  // The Bar (the Toll-Clerk): his 3 s sweep cast; when it ends, everyone not paid on a square is hit and knocked down.
  // From 50% the next sweep comes 10 to 24 s later (the bar reverses at random); alone it turns every 30 s.
  function bar(m, b) {
    const R = RR.bar;
    if (!R) return;
    if (!b.bar && m.cast && m.cast.ability === 'th_bar_sweep') {
      b.bar = { end: m.cast.endTick, cast: { ...m.cast } };
      emit({ type: 'raid_bar', id: m.id, zone: m.zone, kind: 'start', reverse: m.hp / m.hpMax <= R.reverseAt });
    }
    if (!b.bar) return;
    holdCast(m, b.bar, 'th_bar_sweep');
    if (now() < b.bar.end) return;
    b.bar = null;
    const heroes = heroesIn(m.zone, true).filter((h) => !hasAura(h, 'th_sold'));
    if (!heroes.length) return;
    const solo = heroesIn(m.zone, true).length === 1;
    const paid = paidHeroes(heroes, R.squares, R.perSquare, solo);
    const [px, py] = R.pivot, pv = tilePx([px, py]);
    let hit = 0;
    for (const h of heroes) {
      if (paid.has(h.id)) continue;
      hit++;
      K().dealDamage(m, h, K().rawAmount(m, h, { mobHit: R.swings }, {}), { ability: 'th_bar_sweep', school: 'physical' });
      if (!h.dead) {
        K().applyAura(m, h, { id: 'th_knocked', name: 'Knocked Down', icon: 'stun', kind: 'debuff', duration: R.knockSec, flags: ['stun'], drFamily: null }, {});
        knockFrom(h, pv.x, pv.y, R.knockTiles);
      }
    }
    // the next sweep: every 20 s; alone every 30 s; from 50% at random, 10 to 24 s (the bar reverses)
    const rev = m.hp / m.hpMax <= R.reverseAt;
    const next = solo ? R.soloEvery : rev ? rng.int(R.reverse[0], R.reverse[1]) : R.every;
    m.cd.th_bar_sweep = now() + T(next);
    emit({ type: 'raid_bar', id: m.id, zone: m.zone, kind: 'swept', heroes: heroes.length, paid: paid.size, hit, solo, reverse: rev, next });
  }
  function clerk(m, b) {
    if (!b.th) { b.th = true; m.cd.th_bar_sweep = Math.max(m.cd.th_bar_sweep || 0, now() + T(8)); }   // the first sweep 8 s in
    toll(m, b); bar(m, b);
  }

  // Lot! (the Lot-Caller): a tag and three called bidders from the benches; one that reaches the hero sells them into a
  // side pen (safe, out of the fight) until a friend breaks the hurdle or the time runs out.
  function lotEnd(m, b, kind) {
    const L = b.lot;
    if (!L) return;
    for (const id of L.walkers) { const u = D.get(id); if (u && !u.dead) { D.remove(u); emit({ type: 'despawn', id: u.id, template: u.template, zone: u.zone, kind: 'mob' }); } }
    const h = D.get(L.hero);
    dropAura(h, 'th_lot_called');
    emit({ type: 'raid_lot', id: m.id, zone: m.zone, kind, hero: L.hero });
    b.lot = null;
  }
  function soldEnd(m, b, kind) {
    const S = b.sold3;
    if (!S) return;
    const h = D.get(S.hero), u = D.get(S.hurdle);
    dropAura(h, 'th_sold');
    if (u && !u.dead) { D.remove(u); emit({ type: 'despawn', id: u.id, template: u.template, zone: u.zone, kind: 'mob' }); }
    emit({ type: 'raid_lot', id: m.id, zone: m.zone, kind, hero: S.hero });
    b.sold3 = null;
  }
  function lot(m, b) {
    const R = RR.lot;
    if (!R) return;
    if (b.sold3) {
      const h = D.get(b.sold3.hero), u = D.get(b.sold3.hurdle);
      if (!h || h.dead || h.zone !== m.zone) soldEnd(m, b, 'out');
      else if (!u || u.dead) soldEnd(m, b, 'broken');
      else if (now() >= b.sold3.until) soldEnd(m, b, 'opened');
    }
    if (b.lot) {
      const L = b.lot, h = D.get(L.hero);
      const alive = L.walkers.map((id) => D.get(id)).filter((u) => u && !u.dead && u.zone === m.zone);
      if (!h || h.dead || h.zone !== m.zone) { lotEnd(m, b, 'out'); return; }
      if (!alive.length) { lotEnd(m, b, 'saved'); return; }
      if (now() >= L.until) { lotEnd(m, b, 'passed'); return; }
      for (const u of alive) {
        u.threat[h.id] = 1e9;
        if (u.ai && u.ai.mode !== 'combat' && u.ai.mode !== 'reset') D.ai().engage(u, h, false);
        if (u.ai) u.ai.reachTick = now();
      }
      if (alive.some((u) => distPx(u, h.x, h.y) <= R.reachPx)) {
        // Sold: into the nearer side pen, safe and out of the fight, until a friend breaks the hurdle
        lotEnd(m, b, 'sold');
        const solo = heroesIn(m.zone, true).length === 1;
        const pen = R.pens.slice().sort((a, c) => distPx(h, tilePx(a).x, tilePx(a).y) - distPx(h, tilePx(c).x, tilePx(c).y))[0];
        const pp = tilePx(pen);
        h.x = pp.x; h.y = pp.y; h.mx = 0; h.my = 0;
        if (h.cast) K().cancelCast(h, 'move');
        const dur = solo ? R.soloSoldSec : R.soldSec;
        K().applyAura(m, h, { id: 'th_sold', name: 'Sold', icon: 'stun', kind: 'debuff', duration: dur, flags: solo ? ['stun', 'immune'] : ['stun', 'immune', 'untargetable'], drFamily: null }, {});
        const [tx, ty] = freeNear(m.zone, pen[0], pen[1] + 1);
        const u = D.spawnMob({ zone: m.zone, mob: 'em_hurdle', level: m.level, x: tx, y: ty, wander: 0, temporary: true });
        u.raidPen = h.id;
        b.sold3 = { hero: h.id, hurdle: u.id, at: now(), until: now() + T(dur) };
        emit({ type: 'yell', id: m.id, text: `Sold, to the gentleman at the back! ${h.name || 'You'} is sold.` });
        emit({ type: 'raid_lot', id: m.id, zone: m.zone, kind: 'pen', hero: h.id, hurdle: u.id, solo });
      }
      return;
    }
    if (now() < b.nextLot || b.sold3) return;
    b.nextLot = now() + T(R.every);
    const heroes = heroesIn(m.zone, true).filter((x) => !hasAura(x, 'th_sold'));
    if (!heroes.length) return;
    const solo = heroesIn(m.zone, true).length === 1;
    const pool = heroes.length > 1 ? heroes.filter((x) => x.id !== m.ai.target) : heroes;
    const h = pool[rng.int(0, pool.length - 1)];
    K().applyAura(m, h, { id: 'th_lot_called', name: 'Lot!', icon: 'icon_scroll', kind: 'debuff', duration: R.maxSec, drFamily: null }, {});
    const walkers = [];
    for (let i = 0; i < R.bidders; i++) {
      const [fx, fy] = R.from[i % R.from.length];
      const u = D.spawnMob({ zone: m.zone, mob: 'th_called_bidder', level: m.level, x: fx, y: fy, wander: 0, temporary: true });
      u.lotFor = h.id;
      if (solo) K().applyAura(m, u, { id: 'th_slow_bid', name: 'Slow Bid', icon: 'icon_slow', kind: 'debuff', duration: R.maxSec + 2, mods: [{ stat: 'speed', mul: R.soloSpeed / R.speed }], drFamily: null }, {});
      u.threat[h.id] = 1e9;
      if (u.ai) D.ai().engage(u, h, false);
      walkers.push(u.id);
    }
    b.lot = { hero: h.id, walkers, at: now(), until: now() + T(R.maxSec) };
    emit({ type: 'yell', id: m.id, text: `Lot! ${h.name || 'This one'}, who will bid?` });
    emit({ type: 'raid_lot', id: m.id, zone: m.zone, kind: 'called', hero: h.id, walkers, solo });
  }
  // Going once, going twice (the gavel): his 3 s count; on "gone" everyone not paid on a square takes a heavy hit
  function gavel(m, b) {
    const R = RR.gavel;
    if (!R) return;
    if (!b.gavel && m.cast && m.cast.ability === 'th_gavel') {
      b.gavel = { end: m.cast.endTick, cast: { ...m.cast }, at: now(), said: 1 };
      emit({ type: 'yell', id: m.id, text: 'Going once...' }); emit({ type: 'raid_gavel', id: m.id, zone: m.zone, kind: 'start' });
    }
    if (!b.gavel) return;
    holdCast(m, b.gavel, 'th_gavel');
    if (b.gavel.said === 1 && now() - b.gavel.at >= T(1.4)) { b.gavel.said = 2; emit({ type: 'yell', id: m.id, text: 'Going twice...' }); }
    if (now() < b.gavel.end) return;
    b.gavel = null;
    emit({ type: 'yell', id: m.id, text: 'GONE!' });
    const heroes = heroesIn(m.zone, true).filter((h) => !hasAura(h, 'th_sold'));
    if (!heroes.length) return;
    const solo = heroesIn(m.zone, true).length === 1;
    const paid = paidHeroes(heroes, R.squares, R.perSquare, solo);
    let hit = 0;
    for (const h of heroes) {
      if (paid.has(h.id)) continue;
      hit++;
      K().dealDamage(m, h, K().rawAmount(m, h, { mobHit: R.swings }, {}), { ability: 'th_gavel', school: 'physical' });
    }
    emit({ type: 'raid_gavel', id: m.id, zone: m.zone, kind: 'gone', heroes: heroes.length, paid: paid.size, hit, solo });
  }
  // The Book of Lots (from 35%): every hero is Listed (+25% damage taken) until they stand at the lectern a moment
  function book(m, b) {
    const R = RR.book;
    if (!R) return;
    const lec = tilePx(R.lectern);
    if (!b.book) {
      if (m.hp / m.hpMax > R.at) return;
      b.book = { at: now(), until: now() + T(R.windowSec), listed: [], stand: {}, struck: [] };
      for (const h of heroesIn(m.zone, true)) {
        K().applyAura(m, h, { id: 'th_listed', name: 'Listed', icon: 'icon_scroll', kind: 'debuff', duration: 900, mods: [{ stat: 'damageTaken', mul: R.taken }], drFamily: null }, {});
        b.book.listed.push(h.id);
      }
      emit({ type: 'yell', id: m.id, text: 'Every name in the Book is a lot! Strike yours out, if you can reach it.' });
      emit({ type: 'raid_book', id: m.id, zone: m.zone, kind: 'open', heroes: b.book.listed.length, lectern: [...R.lectern] });
      return;
    }
    for (const id of b.book.listed) {
      if (b.book.struck.includes(id)) continue;
      const h = D.get(id);
      if (!h || h.dead || h.zone !== m.zone || !hasAura(h, 'th_listed')) continue;
      if (distPx(h, lec.x, lec.y) <= R.reachPx && !hasAura(h, 'th_sold')) {
        b.book.stand[id] = (b.book.stand[id] || 0) + 1;
        if (b.book.stand[id] >= T(R.standSec)) {
          dropAura(h, 'th_listed');
          b.book.struck.push(id);
          emit({ type: 'raid_book', id: m.id, zone: m.zone, kind: 'struck', hero: id, late: now() > b.book.until });
        }
      } else b.book.stand[id] = 0;
    }
  }
  function caller(m, b) {
    if (!b.th) { b.th = true; m.cd.th_gavel = Math.max(m.cd.th_gavel || 0, now() + T(14)); }          // the first count 14 s in
    lot(m, b); gavel(m, b); book(m, b);
  }
  const RULES = { em_turnpike: toll, em_old_shep: herd, em_weighmaster: weigh, em_crier: sold, em_catchpole: hook, th_toll_clerk: clerk, th_lot_caller: caller };


  function tick() {
    const cs = state.copies;
    if (!cs) return;
    let any = false;
    for (const zid of Object.keys(cs)) if (isRaid(zid)) { any = true; break; }
    if (!any) return;
    for (const m of state.ents) {
      if (m.kind !== 'mob' || !RULES[m.template] || !isRaid(m.zone)) continue;
      const fighting = !m.dead && m.ai && m.ai.mode === 'combat';
      if (!fighting) {
        if (m.ai && m.ai.raid) { raidClear(m, m.ai.raid); m.ai.raid = null; }
        continue;
      }
      const b = m.ai.raid || (m.ai.raid = {
        t0: now(), toll: null, pen: null, nextHerd: now() + T((RR.herd || {}).first || 10),
        weigh: null, sold: null, nextSold: now() + T((RR.sold || {}).first || 10),
        hook: null, nextHook: now() + T((RR.hook || {}).first || 12),
        bar: null, lot: null, sold3: null, nextLot: now() + T((RR.lot || {}).first || 9), gavel: null, book: null,      // s4raid
      });
      RULES[m.template](m, b);
    }
  }
  function herdClear(m, b) {
    const h = D.get(b.pen.hero), u = D.get(b.pen.hurdle);
    if (h) for (const a of [...(h.auras || [])]) if (a.id === 'em_penned') K().removeAura(h, a, 'cancel');
    if (u && !u.dead) { D.remove(u); emit({ type: 'despawn', id: u.id, template: u.template, zone: u.zone, kind: 'mob' }); }
    b.pen = null;
  }
  function raidClear(m, b) {
    if (b.pen) herdClear(m, b);
    // s4raid: a wipe or a reset ends Lot!, opens the pen and closes the Book (Listed goes with it)
    if (b.lot) lotEnd(m, b, 'out');
    if (b.sold3) soldEnd(m, b, 'out');
    if (b.book) { for (const id of b.book.listed) dropAura(D.get(id), 'th_listed'); b.book = null; }
    b.bar = null; b.gavel = null;
    if (b.hook) hookClear(m, b, 'out');
    if (b.sold) {
      const h = D.get(b.sold.hero);
      if (h) { for (const a of [...(h.auras || [])]) if (a.id === 'em_sold_tag') K().removeAura(h, a, 'cancel'); delete h.soldColor; }
      b.sold = null;
    }
    if (b.weigh) {
      const h = D.get(b.weigh.heavy);
      if (h) for (const a of [...(h.auras || [])]) if (a.id === 'em_heavy' || a.id === 'em_weigh_paid') K().removeAura(h, a, 'cancel');
      b.weigh = null;
    }
  }

  return { isRaid, placeOf, onKill, useTicket, tick, weekOf, raidOf, setFor };
}
