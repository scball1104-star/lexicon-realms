// soldtag: the End Market Crier's Sold! tag (em_sold_tag) sets h.soldColor on the tagged hero. Every way the tag ends
// must take that colour off again (the aura's onEnd hook), not only the paths raid.js itself walks (paid, fail, reset).
// Before the fix a dispel, the hero's death, or the tag running out after she left the zone left h.soldColor set.
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';

let CC = null;
const content = () => CC || (CC = { ...buildContent(), nightSpawns: [] });
const assert = (c, m) => { if (!c) throw new Error(m); };
const DAY = 20418;

// two heroes in the Streets wing, fighting the Crier until the first Sold! tag lands
function tagged() {
  const w = createWorld({ seed: 3, content: { ...content(), spawns: [] }, day: DAY });
  const ps = [];
  for (let i = 0; i < 2; i++) { const id = w.addPlayer({ name: `H${i}`, cls: ['warden', 'mender'][i], level: 30 }); w.setParty(id, 5); ps.push(w.get(id)); }
  let zid = null;
  for (const p of ps) { zid = w.internals.dungeons.enter(p, 'endmarket_streets'); p.zone = zid; }
  for (const m of w.state.ents.filter((e) => e.zone === zid && e.kind === 'mob' && e.template !== 'em_crier')) w.internals.remove(m);
  const cr = w.state.ents.find((e) => e.zone === zid && e.template === 'em_crier');
  assert(cr, 'crier');
  for (const p of ps) { p.x = cr.x; p.y = cr.y + 400; p.inCombat = false; }
  w.enqueue(ps[0].id, { t: 'attack', id: cr.id });
  let tag = null;
  for (let i = 0; i < 800 && !tag; i++) { tag = w.step(1).find((e) => e.type === 'raid_sold' && e.kind === 'tag'); for (const p of ps) p.hp = p.hpMax; }
  assert(tag, 'sold tag');
  const h = w.get(tag.hero);
  assert(h.soldColor === tag.color, `soldColor set on tag (${h.soldColor} vs ${tag.color})`);
  return { w, ps, cr, zid, tag, h };
}
const sold = (h) => h.auras.find((a) => a.id === 'em_sold_tag');

export const tests = [
  {
    name: 'soldtag: a dispel of Sold! takes the stall colour off the hero (raid.js then reports cleared)',
    fn() {
      const { w, h } = tagged();
      w.internals.combat.removeAura(h, sold(h), 'dispel');
      assert(h.soldColor === undefined, `soldColor after dispel: ${h.soldColor}`);
      let cleared = null;
      for (let i = 0; i < 5 && !cleared; i++) cleared = w.step(1).find((e) => e.type === 'raid_sold' && e.kind === 'cleared');
      assert(cleared, 'raid_sold cleared');
      assert(h.soldColor === undefined, 'still clear after the raid tick');
    },
  },
  {
    name: 'soldtag: the tagged hero dying takes the stall colour off',
    fn() {
      const { w, ps, h } = tagged();
      w.internals.combat.kill(h, ps.find((p) => p.id !== h.id));
      assert(h.dead && !sold(h), 'dead, tag gone');
      assert(h.soldColor === undefined, `soldColor after death: ${h.soldColor}`);
    },
  },
  {
    name: 'soldtag: the tag running out after the hero left the zone takes the stall colour off',
    fn() {
      const { w, h, tag } = tagged();
      h.zone = 'drovers_reach';                  // out of the raid: raid.js drops b.sold, the aura keeps running
      for (let i = 0; i < 600 && sold(h); i++) w.step(1);
      assert(!sold(h), 'tag ran out');
      assert(h.soldColor === undefined, `soldColor after expiry away: ${h.soldColor} (tag ${tag.color})`);
    },
  },
  {
    name: 'soldtag: paid at the stall still clears, and a later tag sets the colour again',
    fn() {
      const { w, h, tag } = tagged();
      const xy = w.internals.content.raid.sold.stalls[tag.color];
      h.x = xy[0] * 256 + 128; h.y = (xy[1] + 1) * 256 - 16;
      let paid = null;
      for (let i = 0; i < 20 && !paid; i++) paid = w.step(1).find((e) => e.type === 'raid_sold' && e.kind === 'paid');
      assert(paid && h.soldColor === undefined && !sold(h), 'paid and clear');
      let tag2 = null;
      for (let i = 0; i < 800 && !tag2; i++) { tag2 = w.step(1).find((e) => e.type === 'raid_sold' && (e.kind === 'tag' || e.kind === 'jump')); for (const p of w.state.ents) if (p.kind === 'player') p.hp = p.hpMax; }
      assert(tag2 && w.get(tag2.hero).soldColor === tag2.color && sold(w.get(tag2.hero)), 'second tag sets the colour');
    },
  },
];
