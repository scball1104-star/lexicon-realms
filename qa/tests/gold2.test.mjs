// Lane gold2 (BACKLOG 21, 2026-12-04): the gold glut, part two. After gold1 halved kill coin from level 10, the bots still
// ended level 20 with about 7,900 gold and vendor sells were the biggest source. A vendor now pays DROP_RULES.sellMul (0.25)
// of an item's value (src/sim/world.js sellValue, at least 1 gold), and the HUD's `value` (the "Sells for" line and the
// Sell button) shows the same price. Vendor buy prices, chests, kill coin and quest gold are untouched.
// Also the real-code chest check gold1's test lacked: it opens the Barrow cache in a live world and reads the gold paid.
import { assert, eq } from './_helpers.mjs';
import { createWorld, TILE } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { DROP_RULES } from '../../src/data/items.js';

let _C = null;
const content = () => _C || (_C = buildContent());
const step = (w, n = 1) => { let ev = []; for (let i = 0; i < n; i++) ev = ev.concat(w.step() || []); return ev; };
const pays = (v) => (v > 0 ? Math.max(1, Math.round(v * 0.25)) : 0);

export const tests = [
  {
    name: 'gold2: a vendor pays a quarter of the value (DROP_RULES.sellMul), at least 1; the HUD shows that price; buy prices unchanged',
    fn() {
      const C = content();
      eq(DROP_RULES.sellMul, 0.25, 'sellMul is 0.25');
      eq(C.dropRules.sellMul, 0.25, 'the built content carries it');
      const w = createWorld({ seed: 7, content: C });
      const n = w.state.ents.find((e) => e.kind === 'npc' && e.template === 'pell');
      assert(n, 'Pell spawns');
      const id = w.addPlayer({ name: 'Sell', cls: 'warden', level: 20 });
      const p = w.get(id);
      p.zone = n.zone; p.x = n.x; p.y = n.y + 64; p.gold = 0;
      step(w, 3);
      // junk of value 1 (rounds to 0: still pays 1), odd and even values, a stack, and a resolved gear piece
      const junk = Object.entries(C.items).filter(([, d]) => d.kind === 'junk' && d.value > 0);
      const one = junk.find(([, d]) => d.value === 1), odd = junk.find(([, d]) => d.value % 2 === 1 && d.value > 1), even = junk.find(([, d]) => d.value % 2 === 0);
      const gear = Object.entries(C.items).find(([, d]) => d.kind === 'armor' && d.slot === 'chest' && (d.level || 0) >= 10);
      assert(odd && even && gear, 'junk and gear found');
      const rows = [...(one ? [[one[0], 1, null]] : []), [odd[0], 3, null], [even[0], 1, null], [gear[0], 1, { ilvl: 18, rarity: 'magic', affixes: [] }]];
      p.bag = rows.map(([item, qty, inst]) => ({ item, qty, ...(inst ? { inst } : {}) }));
      step(w, 1);
      const shown = w.snapshot().hud[id].bag.items.map((v) => v.value);
      // the vendor window: every stock price is what it was (4 x value for gear, `price` otherwise), not halved
      w.enqueue(id, { t: 'interact', id: n.id });
      const shop = step(w, 2).find((x) => x.type === 'interact' && x.src === id);
      assert(shop && shop.vendor && shop.vendor.items.length, 'the shop window opens');
      for (const s of shop.vendor.items) {
        const d = C.items[s.item];
        if (d.price != null) eq(s.price, d.price, `${s.item}: buy price unchanged`);
      }
      for (let k = 0; k < rows.length; k++) {
        const [item, qty] = rows[k];
        const g0 = p.gold;
        const ev = (() => { w.enqueue(id, { t: 'sell', npc: n.id, bag: 0, item }); return step(w, 1); })();
        const sold = ev.find((x) => x.type === 'inventory' && x.kind === 'sell' && x.id === id);
        assert(sold, `${item}: sold`);
        const raw = sold.gold / qty;     // per item, what the world paid
        const full = rows[k][2] ? null : C.items[item].value;
        if (full != null) eq(raw, pays(full), `${item} (value ${full}): pays ${pays(full)} each`);
        eq(p.gold - g0, sold.gold, `${item}: gold moved by what the event says`);
        eq(shown[k], raw, `${item}: the HUD showed the price the vendor paid`);
        if (full != null && full >= 4) assert(raw < full, `${item}: less than the full value`);
      }
      // the gear piece: a quarter of its resolved value (src/data/items.js gear value), and buyback costs what it paid
      const last = p.buyback[p.buyback.length - 1];
      eq(last.item, gear[0], 'buyback holds the gear piece');
      eq(last.price, shown[rows.length - 1], 'buyback at the price paid');
    },
  },
  {
    name: 'gold2: chests are not halved by gold1 or gold2 (a real Barrow cache, opened in a live world, pays its full range)',
    fn() {
      const C = { ...content(), spawns: [], nightSpawns: [] };
      const ch = C.dungeons.barrow.chest;
      assert(ch && ch.gold[0] >= 10, 'the Barrow cache has a coin range');
      const seen = [];
      for (const seed of [3, 11, 23, 41, 57, 73]) {
        const w = createWorld({ seed, content: C, day: 1 });
        const id = w.addPlayer({ name: 'Ash', cls: 'wayfinder', level: 12, gearMode: 'design' });
        const p = w.get(id);
        const zid = w.internals.dungeons.enter(p, 'barrow');
        const Z = w.content.zones[zid];
        p.zone = zid; p.x = Z.arrival[0] * TILE + 128; p.y = (Z.arrival[1] + 1) * TILE - 16;
        step(w, 3);
        const cache = w.state.ents.find((e) => e.zone === zid && e.template === 'barrow_cache');
        assert(cache && cache.dchest && cache.dchest.kind === 'cache', `seed ${seed}: the Reeve's Strongbox is in the copy`);
        p.bag = p.bag.slice(0, 4);
        const g0 = p.gold || 0;
        p.x = cache.x; p.y = cache.y + 64; w.enqueue(id, { t: 'interact', id: cache.id });
        const ev = step(w, 1);
        const open = ev.find((x) => x.type === 'chest_open' && x.id === id);
        assert(open && open.kind === 'cache', `seed ${seed}: the cache opened`);
        const got = (p.gold || 0) - g0;
        eq(got, open.gold, `seed ${seed}: gold paid is the chest's roll`);
        assert(got >= ch.gold[0] && got <= ch.gold[1], `seed ${seed}: ${got} in the full range ${ch.gold[0]} to ${ch.gold[1]} (half would be under ${ch.gold[0]})`);
        seen.push(got);
      }
      assert(Math.max(...seen) > (ch.gold[0] + ch.gold[1]) / 2, `the rolls reach the upper half of the range (${seen.join(', ')})`);
    },
  },
];
