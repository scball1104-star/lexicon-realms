// Two-handed swords (greatbag, playtest 12/22: "it turns all the swords into 2H and you cannot use shields"). A talent
// node marked `twoHand` (the Warden's Greatblade, src/data/builds2_warden.js) makes the hero hold a one-hand weapon in
// both hands while its rank is held: nothing goes in the off hand. Pure. The numbers stay where they were, on the node.
//
//   twoHanded(content, e)                 does this hero hold the main weapon in both hands now?
//   heldEquip(content, cls, equip, ranks) an equip map as it is held (a screen that has a save, not a live hero): the main
//                                         weapon marked `twoHand` for gear.js, the off hand empty
//   mustStow(content, e, node)            would taking `node` need a bag slot for the off hand, and is there none?
//   fitHands(content, e, { emit, tick })  after any change of talents or a load: the shield comes off into the bags when
//                                         both hands are taken, and goes back on when they are free again
//
// The shield that came off is remembered on the build (e.build.offHand, saved with it): the same piece goes back, if it is
// still in the bags and the off hand is empty. Only a load can meet full bags here (learning refuses first): the shield
// then waits with the pending loot (marked `keep`, so a pile of later drops never pushes it out).
import { bagAdd, bagFree, resolveItem } from './loot.js';

const nodesOf = (content, cls) => (((content.builds2 || {}).classes || {})[cls] || {}).nodes || {};
export function ranksTwoHand(content, cls, ranks) {
  const nodes = nodesOf(content, cls);
  for (const id in ranks || {}) if (ranks[id] > 0 && nodes[id] && nodes[id].twoHand) return true;
  return false;
}
export const twoHanded = (content, e) => !!(e && e.b2 && e.build && ranksTwoHand(content, e.cls, e.build.ranks));
const entryOf = (v) => (typeof v === 'string' ? { item: v } : v);
export const markTwoHand = (v) => ({ ...entryOf(v), twoHand: true });

export function heldEquip(content, cls, equip, ranks) {
  if (!equip || !ranksTwoHand(content, cls, ranks)) return equip;
  const out = { ...equip };
  delete out.off;
  if (out.main) out.main = markTwoHand(out.main);
  return out;
}

export function mustStow(content, e, node) {
  return !!(node && node.twoHand && e.equip && e.equip.off && !twoHanded(content, e) && bagFree(e, content) < 1);
}

/** What makes two copies of a piece the same one after it was stored and taken back (its uid is new then). */
const keyOf = (s) => JSON.stringify([s.item, s.inst ? [s.inst.ilvl, s.inst.rarity, s.inst.affixes, s.inst.q] : null]);

export function fitHands(content, e, { emit = null, tick = 0 } = {}) {
  if (!e.build || !e.equip) return false;
  const say = (kind, item, waiting) => { if (emit) emit({ type: 'inventory', id: e.id, kind, slot: 'off', item, why: 'two_hands', ...(waiting ? { waiting: true } : {}) }); };
  if (twoHanded(content, e)) {
    if (!e.equip.off) return false;
    const off = entryOf(e.equip.off), n = (e.bag || []).length;
    const put = bagAdd(e, off.item, 1, off.inst || null, content) > 0;
    const at = put ? e.bag[n] : null;
    if (!put) (e.pendingLoot = e.pendingLoot || []).push({ item: off.item, qty: 1, ...(off.inst ? { inst: off.inst } : {}), from: null, at: tick, keep: true });
    delete e.equip.off;
    e.build.offHand = { uid: at ? at.uid : null, key: keyOf(at || off) };
    say('unequip', off.item, !put);
    return true;
  }
  const was = e.build.offHand;
  if (!was) return false;
  delete e.build.offHand;
  if (e.equip.off) return false;
  const main = e.equip.main && resolveItem(content, entryOf(e.equip.main), e.cls);
  if (main && main.slot === 'two') return false;
  for (const list of [e.bag, e.pendingLoot]) {
    if (!list) continue;
    let i = was.uid ? list.findIndex((s) => s.uid === was.uid && keyOf(s) === was.key) : -1;
    if (i < 0) i = list.findIndex((s) => keyOf(s) === was.key);
    if (i < 0) continue;
    const [s] = list.splice(i, 1);
    e.equip.off = s.inst ? { item: s.item, inst: s.inst } : s.item;
    say('equip', s.item);
    return true;
  }
  return false;
}
