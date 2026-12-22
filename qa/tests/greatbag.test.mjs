// greatbag (playtest 12/22): Greatblade puts every sword in both hands (src/sim/hands.js), and worn bags come off or are
// swapped (src/sim/world.js takeOffBag, swapBag). The rule under all of it: no item is ever lost, copied or hidden.
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/world.js';
import { bagAdd, bagCapacity } from '../../src/sim/loot.js';
import { heldEquip, twoHanded } from '../../src/sim/hands.js';
import { createRange } from '../../src/sim/range.js';
import { framesFor, createFrameState, applyFrame } from '../../src/net/frames.js';
import { heroSpec } from '../../src/render3d/gear.js';
import { attackClipFor } from '../../src/render3d/anim_clips.js';
import { drawBags, itemTooltip, emptyWhy } from '../../src/ui/menus.js';
import { setItems } from '../../src/ui/gamedata.js';
import { b2FailText } from '../../src/ui/talents2.js';
import { BUILDS2 } from '../../src/data/builds2.js';

const C = buildContent(), GB = 'b2_warden_oathblade_greatblade', KE = 'b2_warden_oathblade_keen_edge';
const BASE = { [KE]: 4 };       // tier 3 needs 4 points
const RARE = { item: 'plank_shield', inst: { ilvl: 9, rarity: 'rare', affixes: [], margins: 1 } };
const js = (v) => JSON.stringify(v);

function hero(spec = {}, w = createWorld({ seed: 9, content: C })) {
  const id = w.addPlayer({ name: 'Ash', cls: 'warden', level: 12, build: { ranks: { ...BASE }, freeRespec: true }, equip: { main: 'gate_sword', off: RARE }, ...spec });
  const p = w.get(id);
  const run = (cmd) => { w.enqueue(id, cmd); return w.step(); };
  const why = (evs) => { const e = evs.find((x) => x.id === id && /_fail$|cmd_reject/.test(x.type)); return e ? e.reason : null; };
  return { w, id, p, run, why, pub: () => w.snapshot().entities.find((e) => e.id === id), hud: () => w.snapshot().hud[id] };
}
/** everything a hero has, however it is held: item and quantity (ids only: a uid or first-time margins may be added) */
function owned(p) {
  const n = {}, add = (i, q = 1) => { n[i] = (n[i] || 0) + q; };
  for (const v of Object.values(p.equip)) if (v) add(typeof v === 'string' ? v : v.item);
  for (const l of [p.bag, p.pendingLoot, p.chest && p.chest.items, p.buyback]) for (const s of l || []) add(s.item, s.qty);
  for (const b of p.bags || []) add(b);
  return js(Object.entries(n).sort());
}
const JUNK = Object.values(C.items).filter((i) => i.kind === 'armor' && i.slot === 'chest').map((i) => i.id);
/** fill the bags until `free` slots are left */
function fill(p, free = 0) { for (let i = 0; p.bag.length < bagCapacity(p, C) - free; i++) assert(bagAdd(p, JUNK[i % JUNK.length], 1, null, C) === 1, 'filled'); }

export const tests = [
  {
    name: 'greatbag: Greatblade takes the shield off into the bags, refuses any shield, and a respec puts the same one back',
    fn() {
      const h = hero(), before = owned(h.p), armor = h.p.stats.armor;
      assert(!h.pub().equip.main.twoHand, 'one hand first');
      const evs = h.run({ t: 'b2_learn', node: GB });
      eq(h.p.build.ranks[GB], 1); assert(!h.p.equip.off, 'the shield is off');
      assert(evs.some((e) => e.type === 'inventory' && e.kind === 'unequip' && e.why === 'two_hands'), 'and the hero is told');
      eq(owned(h.p), before, 'nothing lost'); assert(h.p.stats.armor < armor, 'armor follows');
      eq(h.pub().equip.main.twoHand, true); eq(h.hud().equip.main.twoHands, 'main');
      const k = h.p.bag.findIndex((s) => s.item === 'plank_shield');
      eq(js(h.p.bag[k].inst), js(RARE.inst), 'the same piece'); eq(h.hud().bag.items[k].twoHands, 'off');
      eq(h.why(h.run({ t: 'equip', bag: k, item: 'plank_shield' })), 'two_hands');
      assert(/both hands/.test(itemTooltip(h.hud().bag.items[k]).body), 'the card says why'); assert(emptyWhy(h.hud(), 'off'), 'and the empty hand');
      eq(owned(h.p), before);
      bagAdd(h.p, 'plank_shield', 1, null, C);        // another shield picked up meanwhile is not the one that goes back
      h.p.build.freeRespec = true; h.run({ t: 'b2_respec' });
      eq(js(h.p.equip.off.inst), js(RARE.inst), 'the same shield is back on'); eq(h.p.stats.armor > 0, true);
      assert(!h.pub().equip.main.twoHand && !h.hud().equip.main.twoHands && !h.p.build.offHand, 'one hand again');
      const j = h.p.bag.findIndex((s) => s.item === 'plank_shield');
      eq(h.why(h.run({ t: 'equip', bag: j, item: 'plank_shield' })), null, 'shields allowed again');
    },
  },
  {
    name: 'greatbag: full bags refuse the talent with a clear word and change nothing; with no shield on, full bags do not matter',
    fn() {
      const h = hero(); fill(h.p); const was = owned(h.p), free = h.w.internals.b2.points(h.p).free;
      eq(h.why(h.run({ t: 'b2_learn', node: GB })), 'shield_bag');
      assert(!h.p.build.ranks[GB] && h.p.equip.off, 'nothing changed'); eq(owned(h.p), was); eq(h.w.internals.b2.points(h.p).free, free);
      assert(/shield/.test(b2FailText('shield_bag')), 'player words');
      const n = hero({ equip: { main: 'gate_sword' } }); fill(n.p);
      eq(n.why(n.run({ t: 'b2_learn', node: GB })), null); eq(n.p.build.ranks[GB], 1);
    },
  },
  {
    name: 'greatbag: on and off 30 times (undo, with full bags at times): never a copy, never a loss',
    fn() {
      const h = hero(); fill(h.p, 1); const was = owned(h.p);
      for (let i = 0; i < 30; i++) {
        h.run({ t: 'b2_learn', node: GB }); assert(!h.p.equip.off && h.p.build.ranks[GB], `on ${i}`); eq(owned(h.p), was, `on ${i}`);
        assert(h.p.bag.length <= bagCapacity(h.p, C), 'never past the size');
        h.run({ t: 'b2_undo' }); assert(h.p.equip.off && !h.p.build.ranks[GB], `off ${i}`); eq(owned(h.p), was, `off ${i}`);
      }
      eq(new Set(h.p.bag.map((s) => s.uid)).size, h.p.bag.length, 'every slot its own uid');
    },
  },
  {
    name: 'greatbag: a shield sold, or another worn since, is not conjured back; one stored in the chest and taken out is known',
    fn() {
      const h = hero(); h.run({ t: 'b2_learn', node: GB });
      h.p.bag.splice(h.p.bag.findIndex((s) => s.item === 'plank_shield'), 1);
      const was = owned(h.p); h.run({ t: 'b2_undo' });
      assert(!h.p.equip.off, 'gone is gone'); eq(owned(h.p), was); assert(!h.p.build.offHand);
      const c = hero(); c.run({ t: 'b2_learn', node: GB });
      const [s] = c.p.bag.splice(c.p.bag.findIndex((x) => x.item === 'plank_shield'), 1);
      bagAdd(c.p, s.item, 1, s.inst, C);                 // a new uid, as the chest gives
      c.run({ t: 'b2_undo' }); eq(js(c.p.equip.off.inst), js(RARE.inst));
    },
  },
  {
    name: 'greatbag: an old save with Greatblade and a shield worn is put right on load, full bags and a pile of loot included',
    fn() {
      const build = { ranks: { ...BASE, [GB]: 1 }, freeRespec: true };
      const a = hero({ build }); assert(!a.p.equip.off, 'off'); assert(a.p.bag.some((s) => s.item === 'plank_shield'), 'in the bags');
      const seed = hero({ equip: { main: 'gate_sword' } }); fill(seed.p);
      const pend = Array.from({ length: 24 }, () => ({ item: JUNK[0], qty: 1, from: null, at: 0 }));
      const f = hero({ build, bag: seed.p.bag, pendingLoot: pend });
      eq(f.p.bag.length, bagCapacity(f.p, C)); eq(f.p.pendingLoot.length, 25, 'it waits with the loot, and nothing was pushed out');
      eq(js(f.p.pendingLoot[24].inst), js(RARE.inst)); assert(f.hud().pendingLoot.some((s) => s.item === 'plank_shield'), 'shown in the bags window');
      const n = f.p.pendingLoot.length; f.p.pendingLoot.unshift(f.p.pendingLoot.pop());      // oldest: the first to be pushed out
      eq(f.p.pendingLoot.length, n);
      // saved and loaded again it is still there, once; then room is made and it is taken, then the respec puts it on
      const fields = f.w.saveFields(f.id), again = hero({ ...fields, equip: f.p.equip, bag: f.p.bag, bags: f.p.bags });
      eq(owned(again.p), owned(f.p), 'save and load'); eq(again.p.pendingLoot.filter((s) => s.item === 'plank_shield').length, 1);
      again.p.bag.splice(0, 1); const was = owned(again.p);
      again.run({ t: 'loot_take', index: 0 }); eq(owned(again.p), was, 'taken');
      again.p.build.freeRespec = true; again.run({ t: 'b2_respec' });
      eq(js(again.p.equip.off.inst), js(RARE.inst)); eq(owned(again.p), was);
      // and straight from the waiting pile
      const g = hero({ build, bag: seed.p.bag }); g.p.build.freeRespec = true; const w2 = owned(g.p);
      g.run({ t: 'b2_respec' }); assert(g.p.equip.off && !g.p.pendingLoot.length); eq(owned(g.p), w2);
    },
  },
  {
    name: 'greatbag: Auto and the leaning path take the shield off too; level sync keeps the hold; every suggested Greatblade build is legal and shieldless',
    fn() {
      const reaver = BUILDS2.warden.builds.find((b) => b.id === 'forge_reaver'), upto = reaver.path.indexOf(GB);
      const ranks = {}; for (const id of reaver.path.slice(0, upto)) ranks[id] = (ranks[id] || 0) + 1;
      const h = hero({ level: 20, build: { ranks, leaning: 'forge_reaver' } });
      h.run({ t: 'b2_suggest' }); eq(h.p.build.ranks[GB], 1); assert(!h.p.equip.off && h.p.bag.length === 1);
      h.p.sync = { kind: 'down', from: 20, to: 12 }; h.p.level = 12; h.w.internals.stats.recalc(h.p); h.w.step();
      eq(h.pub().equip.main.twoHand, true, 'synced down: still both hands');
      eq(h.why(h.run({ t: 'equip', bag: 0, item: 'plank_shield' })), 'two_hands');
      h.p.level = 20; h.p.sync = null; h.w.step(); assert(twoHanded(C, h.p));
      for (const b of BUILDS2.warden.builds) {
        const r = createRange({ content: C, cls: 'warden', build: b.id, level: 50 });
        const two = b.path.slice(0, 50).includes(GB);
        eq(!r.hero.equip.off, two, `${b.id} off hand`);
        assert(r.cast('warden_shield_bash') !== false, 'Shield Bash is still a skill of theirs');
      }
    },
  },
  {
    name: 'greatbag: the training range: talents on and off keep one shield; the skills that name a shield still work with Greatblade',
    fn() {
      const r = createRange({ content: C, cls: 'warden', level: 20, gear: { main: 'gate_sword', off: RARE }, ranks: BASE });
      for (let i = 0; i < 5; i++) {
        assert(r.setRanks({ ...BASE, [GB]: 1 }).ok); assert(!r.hero.equip.off && r.hero.bag.length === 1, 'off');
        assert(r.setRanks(BASE).ok); eq(js(r.hero.equip.off.inst), js(RARE.inst)); eq(r.hero.bag.length, 0);
      }
      r.setRanks({ ...BASE, [GB]: 1 });
      for (const id of ['warden_shield_bash', 'warden_gatewheel', 'warden_anvil_drop']) {
        if (!r.world.internals.data.abilities[id]) continue;
        r.reset(); r.hero.res.cur = 100; r.cast(id); r.run(3);
        assert(r.meter().total > 0, `${id} lands`);
      }
    },
  },
  {
    name: 'greatbag: every changed module parses (the training range screen loads only on its first press)',
    async fn() {
      const m = await import('../../src/range/range_open.js'); assert(typeof m.openRange === 'function');
      await import('../../src/render3d/range3d.js'); await import('../../src/ui/ui.js');
    },
  },
  {
    name: 'greatbag: friends see it: the guest\'s frame, the 3D spec, a save\'s portrait, the cuts; other classes are untouched',
    fn() {
      const w = createWorld({ seed: 3, content: C }), h = hero({ party: 1 }, w), g = w.addPlayer({ name: 'Bo', cls: 'mender', party: 1 });
      const tx = framesFor(g), rx = createFrameState(g);
      const see = () => { const evs = w.step(); return applyFrame(rx, JSON.parse(js(tx.frame(w.snapshot(), evs)))).entities.find((e) => e.id === h.id); };
      let e = see(); const one = heroSpec('warden', 0, e.equip, C.items);
      assert(!one.main.two && one.off, 'sword and shield');
      h.run({ t: 'b2_learn', node: GB }); e = see();
      const two = heroSpec('warden', 0, e.equip, C.items);
      eq(two.main.two, true); eq(two.off, null); assert(two.sig !== one.sig, 'the body is rebuilt');
      h.run({ t: 'b2_undo' }); eq(heroSpec('warden', 0, see().equip, C.items).sig, one.sig, 'and back');
      const held = heldEquip(C, 'warden', { main: 'gate_sword', off: RARE }, { [GB]: 1 });
      eq(held.main.twoHand, true); assert(!held.off); const eqp = { main: 'x' }; assert(heldEquip(C, 'mender', eqp, { [GB]: 1 }) === eqp);
      eq(attackClipFor('warden', 'warden_strike', {}, 0, true), 'LR_TwoHand_Overhead'); eq(attackClipFor('warden', 'warden_strike', {}, 0), 'LR_Shield_Overhead');
      // a guest hero (the host's world runs its commands) goes through the same door
      const guest = hero({ party: 1, name: 'Cy' }, w), was = owned(guest.p);
      guest.run({ t: 'b2_learn', node: GB }); assert(!guest.p.equip.off); eq(owned(guest.p), was);
    },
  },
  {
    name: 'greatbag bags: one comes off, a bigger goes on over it in one step, the satchel stays, a stale click does nothing',
    fn() {
      const h = hero({ bags: ['starter_satchel', 'travel_satchel', 'drovers_pack', 'travel_satchel'], bag: [{ item: 'loom_bag', qty: 1 }, { item: 'potion', qty: 3 }] });
      const was = owned(h.p), cap = bagCapacity(h.p, C);
      eq(h.hud().bag.maxBags, 4);
      eq(h.why(h.run({ t: 'equip', bag: 0, item: 'loom_bag' })), 'bags_full', 'no place chosen: refused, and the window asks');
      eq(h.why(h.run({ t: 'equip', bag: 0, item: 'loom_bag', over: 0, overItem: 'starter_satchel' })), 'satchel');
      eq(h.why(h.run({ t: 'equip', bag: 0, item: 'loom_bag', over: 1, overItem: 'drovers_pack' })), 'no_item', 'stale');
      eq(h.why(h.run({ t: 'unequip', slot: 'bag', index: 0, item: 'starter_satchel' })), 'satchel');
      for (const index of [9, -1, null, 'x']) eq(h.why(h.run({ t: 'unequip', slot: 'bag', index, item: 'loom_bag' })), 'no_item');
      eq(owned(h.p), was);
      eq(h.why(h.run({ t: 'equip', bag: 0, item: 'loom_bag', over: 1, overItem: 'travel_satchel' })), null);
      eq(js(h.p.bags), js(['starter_satchel', 'loom_bag', 'drovers_pack', 'travel_satchel'])); eq(h.p.bag[0].item, 'travel_satchel');
      eq(bagCapacity(h.p, C), cap + 4); eq(owned(h.p), was);
      eq(h.why(h.run({ t: 'unequip', slot: 'bag', index: 2, item: 'drovers_pack' })), null);
      eq(h.p.bags.length, 3); eq(bagCapacity(h.p, C), cap + 4 - 10); eq(owned(h.p), was);
      // a taken-off bag is an item like any other: back on, or sold
      const k = h.p.bag.findIndex((s) => s.item === 'drovers_pack'); eq(h.why(h.run({ t: 'equip', bag: k, item: 'drovers_pack', uid: h.p.bag[k].uid })), null);
      eq(owned(h.p), was); assert(h.hud().bag.items.find((i) => i.item === 'travel_satchel').value > 0, 'a vendor buys it');
    },
  },
  {
    name: 'greatbag bags: a taken-off bag stores in the Lantern Chest and comes back, and sells and is bought back, at a real chest and vendor',
    fn() {
      const w = createWorld({ seed: 5, content: C }), T = 256;
      const c = w.state.ents.find((e) => e.chest), v = w.state.ents.find((e) => e.kind === 'npc' && ((C.npcs[e.template] || {}).vendor || {}).items);
      const h = hero({ zone: c.zone, x: Math.floor(c.x / T), y: Math.floor(c.y / T) + 1, bags: ['starter_satchel', 'loom_bag'], gold: 500 }, w), was = owned(h.p);
      eq(h.why(h.run({ t: 'unequip', slot: 'bag', index: 1, item: 'loom_bag' })), null);
      eq(h.why(h.run({ t: 'chest_store', chest: c.id, bag: 0, item: 'loom_bag', tab: 'hero' })), null); eq(h.p.chest.items[0].item, 'loom_bag'); eq(owned(h.p), was);
      eq(h.why(h.run({ t: 'chest_take', chest: c.id, tab: 'hero', index: 0, item: 'loom_bag' })), null); eq(owned(h.p), was);
      Object.assign(h.p, { zone: v.zone, x: v.x, y: v.y + T });
      eq(h.why(h.run({ t: 'sell', npc: v.id, bag: 0, item: 'loom_bag' })), null); assert(h.p.gold > 500, 'paid'); eq(h.p.bag.length, 0); eq(owned(h.p), was);
      eq(h.why(h.run({ t: 'buyback', npc: v.id, index: 0 })), null); eq(h.p.gold, 500);
      eq(h.why(h.run({ t: 'equip', bag: 0, item: 'loom_bag' })), null); eq(js(h.p.bags), js(['starter_satchel', 'loom_bag'])); eq(owned(h.p), was);
    },
  },
  {
    name: 'greatbag bags: what would not fit is refused with the slots short (the bag itself counted); a bigger bag fits even when full',
    fn() {
      const h = hero({ bags: ['starter_satchel', 'travel_satchel'] }); fill(h.p); const was = owned(h.p);       // 16 + 8
      const off = (h2) => h2.run({ t: 'unequip', slot: 'bag', index: 1, item: 'travel_satchel' }).find((e) => e.type === 'inventory_fail');
      eq(off(h).reason, 'bag_short'); eq(off(h).short, 9); eq(owned(h.p), was);
      h.p.bag.length = 16; eq(off(h).short, 1, 'the bag needs a slot too');
      h.p.bag.length = 15; assert(!off(h)); eq(h.p.bag.length, 16); eq(bagCapacity(h.p, C), 16); eq(h.p.bags.length, 1);
      const f = hero({ bags: ['starter_satchel', 'loom_bag'], bag: [{ item: 'travel_satchel', qty: 1 }] }); fill(f.p); const w2 = owned(f.p);
      const less = f.run({ t: 'equip', bag: 0, item: 'travel_satchel', over: 1, overItem: 'loom_bag' }).find((e) => e.type === 'inventory_fail');
      eq(less.short, 4, 'a smaller one over it'); eq(owned(f.p), w2);
      const b = hero({ bags: ['starter_satchel', 'travel_satchel'], bag: [{ item: 'loom_bag', qty: 1 }] }); fill(b.p); const w3 = owned(b.p);
      eq(b.why(b.run({ t: 'equip', bag: 0, item: 'loom_bag', over: 1, overItem: 'travel_satchel' })), null); eq(owned(b.p), w3);
      for (let i = 0; i < 40; i++) { const o = b.p.bags[1], n = b.p.bag[0].item; b.run({ t: 'equip', bag: 0, item: n, over: 1, overItem: o }); eq(owned(b.p), w3); assert(b.p.bag.length <= bagCapacity(b.p, C)); }
    },
  },
  {
    name: 'greatbag bags: the window shows four places with sizes inside it, PC and phone, and the replace card offers the smallest first',
    fn() {
      setItems(C.items);
      const noop = () => {}, ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (t[k] = noop)), set: (t, k, v) => { t[k] = v; return true; } });
      const gfx = () => new Proxy({ ls: (n) => n, mid: (n) => n / 2, textW: (s) => String(s).length * 6, clip: (s) => String(s), big: false }, { get: (t, k) => (k in t ? t[k] : k === 'wrap' ? (s) => [String(s)] : k === 'skin' || k === 'tome' ? null : noop) });
      const h = hero({ bags: ['starter_satchel', 'loom_bag', 'travel_satchel', 'drovers_pack'], bag: [{ item: 'loom_bag', qty: 1 }] });
      for (const L of [{ W: 640, H: 360, touch: false, minHit: 15 }, { W: 640, H: 360, touch: true, minHit: 34 }]) {
        const calls = [], act = { bagOff: (k) => calls.push(['off', k]), bagSwap: (i, k) => calls.push(['swap', i, k]), useItem: noop, send: noop };
        const st = { itemPick: null, open: new Set(['bags']) }, m = { ...h.hud(), gold: 1234567 };
        const draw = () => { const R = []; drawBags(ctx, { g: gfx(), L }, m, st, R, act); return R; };
        let R = draw(); const win = R.find((r) => r.kind === 'window' && r.id === 'bags') || R.find((r) => r.kind === 'window'), worn = R.filter((r) => r.kind === 'wornbag');
        eq(worn.length, 4); for (const r of worn) assert(r.rect.x >= win.rect.x && r.rect.x + r.rect.w <= win.rect.x + win.rect.w && r.rect.y + r.rect.h <= win.rect.y + win.rect.h, 'inside');
        for (const c of R.filter((r) => r.kind === 'bag')) assert(c.rect.y + c.rect.h <= worn[0].rect.y, 'clear of the grid');
        worn[2].on(0); R = draw(); R.find((r) => r.label === 'card:swap for loom bag (12)').on(); eq(js(calls.pop()), js(['swap', 0, 2]));
        worn[1].on(0); R = draw(); assert(!R.some((r) => /^card:swap/.test(r.label || '')), 'nothing bigger to offer'); R.find((r) => r.label === 'card:take off').on(); eq(js(calls.pop()), js(['off', 1]));
        worn[0].on(0); R = draw(); assert(!R.some((r) => r.label === 'card:take off'), 'the satchel stays'); worn[0].on(2); eq(calls.length, 0);
        st.itemPick = { kind: 'bagswap', key: 0, id: m.bag.items[0].uid }; R = draw();
        const opts = R.filter((r) => /^card:replace/.test(r.label || '')).map((r) => r.label);
        eq(opts[0], 'card:replace travel satchel (8)'); eq(opts.length, 3);
        R.find((r) => r.label === opts[0]).on(); eq(js(calls.pop()), js(['swap', 0, 2])); eq(st.itemPick, null);
      }
    },
  },
];
